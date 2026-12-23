import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import BatchFormModal from './BatchFormModal';
import type { BatchStaffView, UpdateBatchPayload } from '../../../types/batch.types';

/**
 * Interaction tests for the create/edit dialog: field validation messages,
 * duplicate-submit protection, the no-change guard, the only-changed-fields
 * PATCH payload and inline server-error handling.
 */

afterEach(() => cleanup());

const batch: BatchStaffView = {
  id: 'batch-1',
  name: 'B2 (June 2026)',
  startDate: '2027-06-01T00:00:00.000Z',
  endDate: '2027-08-31T18:29:59.999Z',
  startDay: '2027-06-01',
  endDay: '2027-08-31',
  status: 'UPCOMING',
  isArchived: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  batchCode: 'IISPPR-ABCD1234',
  hr: [{ id: 'hr-1', username: 'rita', email: 'rita@example.com' }],
  counts: { interns: 12, teams: 3 },
};

const fillCreateForm = () => {
  fireEvent.change(screen.getByLabelText('Batch name'), { target: { value: 'B3 (Dec 2027)' } });
  fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2027-12-01' } });
  fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2028-02-29' } });
};

describe('BatchFormModal — create mode', () => {
  it('shows the three required messages and never calls the API on an empty form', () => {
    const onCreate = vi.fn(() => Promise.resolve());
    render(<BatchFormModal batch={null} onCreate={onCreate} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Create batch' }));

    expect(screen.getByText('Batch name is required.')).toBeTruthy();
    expect(screen.getByText('Start date is required.')).toBeTruthy();
    expect(screen.getByText('End date is required.')).toBeTruthy();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('rejects an end date before the start date with the backend message', () => {
    const onCreate = vi.fn(() => Promise.resolve());
    render(<BatchFormModal batch={null} onCreate={onCreate} onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Batch name'), { target: { value: 'B3 (Dec 2027)' } });
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2027-12-01' } });
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2027-11-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create batch' }));

    expect(screen.getByText('End date cannot be earlier than the start date.')).toBeTruthy();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('submits the validated payload and closes on success', async () => {
    const onCreate = vi.fn(() => Promise.resolve());
    const onClose = vi.fn();
    render(<BatchFormModal batch={null} onCreate={onCreate} onClose={onClose} />);

    fillCreateForm();
    fireEvent.click(screen.getByRole('button', { name: 'Create batch' }));

    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith({
        name: 'B3 (Dec 2027)',
        startDate: '2027-12-01',
        endDate: '2028-02-29',
      }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('blocks a duplicate submit while the first request is in flight', async () => {
    const deferred: { resolve?: () => void } = {};
    const onCreate = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          deferred.resolve = resolve;
        }),
    );
    const onClose = vi.fn();
    render(<BatchFormModal batch={null} onCreate={onCreate} onClose={onClose} />);

    fillCreateForm();
    const submit = screen.getByRole('button', { name: 'Create batch' });
    fireEvent.click(submit);
    fireEvent.click(submit);

    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    deferred.resolve?.();
    // The dialog closes only after the single in-flight request resolves.
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it('keeps the dialog open with an inline message when the server rejects (409)', async () => {
    const onCreate = vi.fn(() => Promise.reject({ status: 409, message: 'A batch with this name already exists.' }));
    const onClose = vi.fn();
    render(<BatchFormModal batch={null} onCreate={onCreate} onClose={onClose} />);

    fillCreateForm();
    fireEvent.click(screen.getByRole('button', { name: 'Create batch' }));

    expect(await screen.findByText('A batch with this name already exists.')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('BatchFormModal — edit mode', () => {
  it('disables save while nothing changed', () => {
    const onUpdate = vi.fn(() => Promise.resolve());
    render(<BatchFormModal batch={batch} onUpdate={onUpdate} onClose={vi.fn()} />);

    const submit = screen.getByRole('button', { name: 'Save changes' });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('No changes to save yet.')).toBeTruthy();

    fireEvent.click(submit);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('PATCHes only the fields that actually changed', async () => {
    const onUpdate = vi.fn((_batchId: string, _payload: UpdateBatchPayload) => Promise.resolve());
    const onClose = vi.fn();
    render(<BatchFormModal batch={batch} onUpdate={onUpdate} onClose={onClose} />);

    fireEvent.change(screen.getByLabelText('Batch name'), { target: { value: 'B2 renamed' } });
    const submit = screen.getByRole('button', { name: 'Save changes' });
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(submit);

    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('batch-1', { name: 'B2 renamed' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('validates the new date range before sending', () => {
    const onUpdate = vi.fn(() => Promise.resolve());
    render(<BatchFormModal batch={batch} onUpdate={onUpdate} onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2027-01-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(screen.getByText('End date cannot be earlier than the start date.')).toBeTruthy();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('shows a server error inline and keeps the typed values', async () => {
    const onUpdate = vi.fn(() => Promise.reject({ status: 409, message: 'Batch has already started.' }));
    render(<BatchFormModal batch={batch} onUpdate={onUpdate} onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Batch name'), { target: { value: 'B2 renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Batch has already started.')).toBeTruthy();
    expect((screen.getByLabelText('Batch name') as HTMLInputElement).value).toBe('B2 renamed');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
