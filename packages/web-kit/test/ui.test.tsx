import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { ConfirmDialog } from '../src/ui/ConfirmDialog.tsx';
import { OtpInput } from '../src/ui/OtpInput.tsx';
import { OtpTiles } from '../src/ui/OtpTiles.tsx';
import { StatusPill } from '../src/ui/StatusPill.tsx';
import { Stepper } from '../src/ui/Stepper.tsx';
import { Timer } from '../src/ui/Timer.tsx';

test('Stepper clamps and disables at bounds', async () => {
  const onChange = vi.fn();
  const { rerender } = render(<Stepper value={2} min={2} max={3} onChange={onChange} suffix="h" />);
  expect(screen.getByRole('button', { name: /decrease/i })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: /increase/i }));
  expect(onChange).toHaveBeenCalledWith(3);
  rerender(<Stepper value={3} min={2} max={3} onChange={onChange} suffix="h" />);
  expect(screen.getByRole('button', { name: /increase/i })).toBeDisabled();
  expect(screen.getByText('3 h')).toBeInTheDocument();
});

test('OtpTiles shows four digits with an accessible label', () => {
  render(<OtpTiles code="4827" />);
  expect(screen.getByLabelText('Code 4 8 2 7')).toBeInTheDocument();
  expect(screen.getAllByText(/^\d$/)).toHaveLength(4);
});

test('OtpInput completes after four digits and ignores letters', async () => {
  const onComplete = vi.fn();
  render(<OtpInput length={4} onComplete={onComplete} />);
  const first = screen.getAllByRole('textbox')[0]!;
  await userEvent.click(first);
  await userEvent.keyboard('4a827');
  expect(onComplete).toHaveBeenCalledWith('4827');
});

test('Timer shows elapsed clock', () => {
  render(<Timer since={1_000_000} now={() => 1_000_000 + 6130000} />);
  expect(screen.getByText('1:42:10')).toBeInTheDocument();
});

test('ConfirmDialog confirms on button and cancels on Escape', async () => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(<ConfirmDialog open title="Waive ₹200?" body="The customer won't be charged." confirmLabel="Waive" onConfirm={onConfirm} onCancel={onCancel} />);
  expect(screen.getByRole('dialog', { name: 'Waive ₹200?' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Waive' }));
  expect(onConfirm).toHaveBeenCalled();
  await userEvent.keyboard('{Escape}');
  expect(onCancel).toHaveBeenCalled();
});

test('StatusPill labels the state', () => {
  render(<StatusPill state="awaiting_payment" />);
  expect(screen.getByText('Extra due')).toHaveClass('pill-awaiting_payment');
});

test('ConfirmDialog keeps focus in a field while the parent re-renders', async () => {
  function Host() {
    const [v, setV] = (globalThis as any).React_useState('');
    return (
      <ConfirmDialog open title="Reject" body={<input aria-label="reason" value={v} onChange={(e) => setV(e.target.value)} />} confirmLabel="Reject" onConfirm={() => {}} onCancel={() => {}} />
    );
  }
  const { useState } = await import('react');
  (globalThis as any).React_useState = useState;
  render(<Host />);
  await userEvent.click(screen.getByLabelText('reason'));
  await userEvent.keyboard('Blurry');
  expect(screen.getByLabelText('reason')).toHaveValue('Blurry');
});

test('OtpInput accepts a whole code pasted or autofilled into the first box', async () => {
  const onComplete = vi.fn();
  render(<OtpInput length={4} onComplete={onComplete} />);
  await userEvent.click(screen.getAllByRole('textbox')[0]!);
  await userEvent.paste('4827');
  expect(onComplete).toHaveBeenCalledWith('4827');
});

test('danger dialogs focus Cancel, show errors inside, and ignore cancel while busy', async () => {
  const onCancel = vi.fn();
  render(<ConfirmDialog open danger busy title="Refund ₹400?" confirmLabel="Refund" error="Gateway down" onConfirm={() => {}} onCancel={onCancel} />);
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  expect(screen.getByRole('dialog')).toHaveTextContent('Gateway down');
  await userEvent.keyboard('{Escape}');
  expect(onCancel).not.toHaveBeenCalled();
});
