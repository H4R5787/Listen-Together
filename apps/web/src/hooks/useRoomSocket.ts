import { useCallback, useEffect, useRef, useState } from 'react';
import type { GiphyStickerDTO, MusicSearchResult, SocketAck } from '@listen-together/shared';
import { disconnectSocket, getOrCreateSocket, type AppSocket } from '../lib/socket';
import { useAuthStore } from '../stores/authStore';
import { useRoomStore } from '../stores/roomStore';
import { useClockSync } from './useClockSync';

const EMOJI_SEGMENT_REGEX = /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/gu;

function extractChatEmojis(message: string): string[] {
  if (message.startsWith('🎵 Song suggestion:') || message.startsWith('[sticker:')) {
    return [];
  }
  const matches = message.match(EMOJI_SEGMENT_REGEX);
  if (!matches || matches.length === 0) {
    return [];
  }
  const withoutEmojis = message.replace(EMOJI_SEGMENT_REGEX, '').trim();
  const limit = withoutEmojis.length === 0 ? 5 : 1;
  return matches.slice(0, limit);
}

export function useRoomSocket(roomId: string | undefined) {
  const token = useAuthStore((s) => s.token);
  const [socket, setSocket] = useState<AppSocket | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  const {
    applySnapshot,
    applyPlaybackState,
    setRoom,
    setParticipants,
    setQueue,
    setVoteSkip,
    appendMessage,
    addReaction,
    setConnectionStatus,
    setPlayerError,
    setRoomClosedReason,
    setActionError,
  } = useRoomStore();

  const { getEstimatedServerNow, runBurst } = useClockSync(socket, isConnected);
  const runBurstRef = useRef(runBurst);
  runBurstRef.current = runBurst;

  useEffect(() => {
    if (!roomId || !token) return;

    const sock = getOrCreateSocket(token);
    setSocket(sock);
    setConnectionStatus('connecting');

    const joinCurrentRoom = () => {
      sock.emit('room:join', { roomId }, (res) => {
        if (!res.ok) {
          if (res.error.code === 'ROOM_CLOSED') {
            setRoomClosedReason(res.error.message);
          } else {
            setActionError(res.error.message);
          }
          return;
        }
        applySnapshot(res.data);
        runBurstRef.current();
      });
    };

    const onConnect = () => {
      setIsConnected(true);
      setConnectionStatus('connected');
      setActionError(null);
      joinCurrentRoom();
    };

    const onDisconnect = () => {
      setIsConnected(false);
      setConnectionStatus('reconnecting');
    };

    const onConnectError = (err: Error) => {
      setIsConnected(false);
      setConnectionStatus('disconnected');
      setActionError(err.message === 'UNAUTHORIZED' ? 'Session expired — please rejoin.' : err.message);
    };

    sock.on('connect', onConnect);
    sock.on('disconnect', onDisconnect);
    sock.on('connect_error', onConnectError);

    sock.on('room:state', (snapshot) => {
      applySnapshot(snapshot);
    });

    sock.on('room:participantJoined', (payload) => {
      setParticipants(payload.participants);
    });

    sock.on('room:participantLeft', (payload) => {
      setParticipants(payload.participants, payload.newOwnerId);
    });

    sock.on('room:settingsUpdated', (payload) => {
      setRoom(payload.room);
      if (payload.room.queueMode === 'HOST_ONLY') {
        const currentVoteSkip = useRoomStore.getState().voteSkip;
        if (currentVoteSkip && (currentVoteSkip.voteCount > 0 || currentVoteSkip.voterIds.length > 0)) {
          setVoteSkip({
            ...currentVoteSkip,
            voterIds: [],
            voteCount: 0,
          });
        }
      }
    });

    sock.on('room:closed', (payload) => {
      setRoomClosedReason(payload.reason);
    });

    sock.on('playback:state', (state) => {
      applyPlaybackState(state);
    });

    sock.on('playback:trackChanged', (payload) => {
      setPlayerError(null);
      setVoteSkip(payload.voteSkip);
      applyPlaybackState(payload.playback, true);
      runBurstRef.current();
    });

    sock.on('queue:updated', (payload) => {
      setQueue(payload.queue, payload.playedTracks);
    });

    sock.on('queue:voteUpdated', (payload) => {
      setVoteSkip(payload.voteSkip);
    });

    sock.on('chat:message', (msg) => {
      const alreadyExists = useRoomStore.getState().messages.some((m) => m.id === msg.id);
      appendMessage(msg);
      if (!alreadyExists) {
        const emojis = extractChatEmojis(msg.message);
        emojis.forEach((emoji, idx) => {
          addReaction({
            id: `chat-emoji-${msg.id}-${idx}`,
            roomId: msg.roomId,
            senderId: msg.senderId,
            senderName: msg.senderName,
            emoji,
            createdAt: msg.createdAt,
          });
        });
      }
    });

    sock.on('chat:reaction', (reaction) => {
      addReaction(reaction);
    });

    sock.on('sync:response', (state) => {
      applyPlaybackState(state, true);
    });

    sock.on('error', (err) => {
      setActionError(err.message);
    });

    if (sock.connected) {
      onConnect();
    } else {
      sock.connect();
    }

    return () => {
      sock.off('connect', onConnect);
      sock.off('disconnect', onDisconnect);
      sock.off('connect_error', onConnectError);
      sock.off('room:state');
      sock.off('room:participantJoined');
      sock.off('room:participantLeft');
      sock.off('room:settingsUpdated');
      sock.off('room:closed');
      sock.off('playback:state');
      sock.off('playback:trackChanged');
      sock.off('queue:updated');
      sock.off('queue:voteUpdated');
      sock.off('chat:message');
      sock.off('chat:reaction');
      sock.off('sync:response');
      sock.off('error');
      disconnectSocket();
      setIsConnected(false);
    };
  }, [
    roomId,
    token,
    applySnapshot,
    applyPlaybackState,
    setRoom,
    setParticipants,
    setQueue,
    setVoteSkip,
    appendMessage,
    addReaction,
    setConnectionStatus,
    setPlayerError,
    setRoomClosedReason,
    setActionError,
  ]);

  const handleAck = useCallback(
    <T,>(res: SocketAck<T> | undefined) => {
      if (res && !res.ok) {
        setActionError(res.error.message);
      }
    },
    [setActionError],
  );

  const play = useCallback(() => {
    if (!socket || !roomId) return;
    const version = useRoomStore.getState().playback?.stateVersion;
    socket.emit('playback:play', { roomId, expectedStateVersion: version }, handleAck);
  }, [socket, roomId, handleAck]);

  const pause = useCallback(() => {
    if (!socket || !roomId) return;
    const version = useRoomStore.getState().playback?.stateVersion;
    socket.emit('playback:pause', { roomId, expectedStateVersion: version }, handleAck);
  }, [socket, roomId, handleAck]);

  const seek = useCallback(
    (positionMs: number) => {
      if (!socket || !roomId) return;
      const version = useRoomStore.getState().playback?.stateVersion;
      socket.emit('playback:seek', { roomId, positionMs, expectedStateVersion: version }, handleAck);
    },
    [socket, roomId, handleAck],
  );

  const skip = useCallback(() => {
    if (!socket || !roomId) return;
    const version = useRoomStore.getState().playback?.stateVersion;
    socket.emit('playback:skip', { roomId, expectedStateVersion: version }, handleAck);
  }, [socket, roomId, handleAck]);

  const previous = useCallback(() => {
    if (!socket || !roomId) return;
    const version = useRoomStore.getState().playback?.stateVersion;
    socket.emit('playback:previous', { roomId, expectedStateVersion: version }, handleAck);
  }, [socket, roomId, handleAck]);

  const replay = useCallback(() => {
    if (!socket || !roomId) return;
    const current = useRoomStore.getState().playback;
    const version = current?.stateVersion;
    socket.emit(
      'playback:seek',
      { roomId, positionMs: 0, expectedStateVersion: version },
      (res) => {
        handleAck(res);
        if (res?.ok && !res.data.isPlaying) {
          socket.emit(
            'playback:play',
            { roomId, expectedStateVersion: res.data.stateVersion },
            handleAck,
          );
        }
      },
    );
  }, [socket, roomId, handleAck]);

  const notifyTrackEnded = useCallback(
    (trackId: string, stateVersion: number) => {
      if (!socket || !roomId) return;
      socket.emit('playback:trackEnded', { roomId, trackId, stateVersion }, handleAck);
    },
    [socket, roomId, handleAck],
  );

  const addTrack = useCallback(
    (track: MusicSearchResult) =>
      new Promise<boolean>((resolve) => {
        if (!socket || !roomId) {
          resolve(false);
          return;
        }
        socket.emit('queue:add', { roomId, track }, (res) => {
          handleAck(res);
          if (res?.ok && res.data) {
            setQueue(res.data.queue, res.data.playedTracks);
            applyPlaybackState(res.data.playback);
          }
          resolve(Boolean(res?.ok));
        });
      }),
    [socket, roomId, handleAck, setQueue, applyPlaybackState],
  );

  const removeQueueItem = useCallback(
    (queueItemId: string) => {
      if (!socket || !roomId) return;
      socket.emit('queue:remove', { roomId, queueItemId }, handleAck);
    },
    [socket, roomId, handleAck],
  );

  const reorderQueueItem = useCallback(
    (queueItemId: string, targetIndex: number) => {
      if (!socket || !roomId) return;
      socket.emit('queue:reorder', { roomId, queueItemId, targetIndex }, handleAck);
    },
    [socket, roomId, handleAck],
  );

  const voteSkip = useCallback(() => {
    if (!socket || !roomId) return;
    socket.emit('queue:voteSkip', { roomId }, handleAck);
  }, [socket, roomId, handleAck]);

  const sendChat = useCallback(
    (message: string) =>
      new Promise<boolean>((resolve) => {
        if (!socket || !roomId) {
          resolve(false);
          return;
        }
        socket.emit('chat:send', { roomId, message }, (res) => {
          handleAck(res);
          resolve(Boolean(res?.ok));
        });
      }),
    [socket, roomId, handleAck],
  );

  const sendSticker = useCallback(
    (sticker: GiphyStickerDTO) =>
      new Promise<boolean>((resolve) => {
        if (!socket || !roomId) {
          resolve(false);
          return;
        }
        socket.emit('chat:sendSticker', { roomId, sticker }, (res) => {
          handleAck(res);
          resolve(Boolean(res?.ok));
        });
      }),
    [socket, roomId, handleAck],
  );

  const sendReaction = useCallback(
    (emoji: string) => {
      if (!socket || !roomId) return;
      socket.emit('chat:reaction', { roomId, emoji }, handleAck);
    },
    [socket, roomId, handleAck],
  );

  const requestSync = useCallback(() => {
    if (!socket || !roomId) return;
    runBurstRef.current();
    socket.emit('sync:request', { roomId }, handleAck);
  }, [socket, roomId, handleAck]);

  const leaveRoomSocket = useCallback(() => {
    if (!socket || !roomId) return;
    socket.emit('room:leave', { roomId });
  }, [socket, roomId]);

  return {
    socket,
    isConnected,
    getEstimatedServerNow,
    play,
    pause,
    seek,
    skip,
    previous,
    replay,
    notifyTrackEnded,
    addTrack,
    removeQueueItem,
    reorderQueueItem,
    voteSkip,
    sendChat,
    sendSticker,
    sendReaction,
    requestSync,
    leaveRoomSocket,
  };
}
