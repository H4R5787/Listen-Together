import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { LandingPage } from '../pages/LandingPage';

describe('LandingPage', () => {
  it('renders product introduction, create/join CTAs, and sync architecture overview', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );

    expect(screen.getByText(/Press play together/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Flga/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('link', { name: /Create Listening Room/i })).toHaveAttribute(
      'href',
      '/create',
    );
    expect(screen.getByRole('link', { name: /Join with Room Code/i })).toHaveAttribute(
      'href',
      '/join',
    );
    expect(screen.getByText(/NTP Clock Offset Calibration/i)).toBeInTheDocument();
    expect(screen.getByText(/Server-Authoritative State/i)).toBeInTheDocument();
    expect(screen.getByText(/Continuous Drift Correction/i)).toBeInTheDocument();
  });
});
