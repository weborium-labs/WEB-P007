import { useEffect, useState, type FormEvent } from 'react';
import ManagerPicker, { managerIdsOf } from '../../component/cohort/ManagerPicker';
import { X } from 'lucide-react';

import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage, getApiErrorStatus } from '../../services/onboarding.service';
import {
    addTeamInterns,
    createTeam,
    deleteTeam,
    removeTeamInterns,
    renameTeam,
    setTeamManagers,
    type Team,
} from '../../services/team.service';
import type { Person } from '../../page/cohort/cohort.utils';

interface Props {
    batchId: string;
    team: Team | null;
    interns: Person[];
    onClose: () => void;
    onChanged: () => void;
}

export default function TeamFormModal({ batchId, team, interns, onClose, onChanged }: Props) {
    const { addToast } = useToast();
    const [name, setName] = useState(team?.name ?? '');
    const [selected, setSelected] = useState(() => new Set(team?.interns.map((i) => i.id)));
    const [search, setSearch] = useState('');
    const [managerIds, setManagerIds] = useState<string[]>(() => (team ? managerIdsOf(team) : []));
    const [busy, setBusy] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [busy, onClose]);

    const fail = (e: unknown, title: string) => {
        const message = getApiErrorMessage(e, 'Something went wrong. Please try again.');
        setError(message);
        addToast(message, 'error', 5000, title);
        // Part of a multi-step save may have landed, so always resync.
        onChanged();
        if (getApiErrorStatus(e) === 404) onClose();
    };

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (busy) return;
        const trimmed = name.trim();
        if (trimmed.length < 2 || trimmed.length > 80) {
            setError('Team name must be 2–80 characters.');
            return;
        }
        setBusy(true);
        setError('');
        try {
            if (!team) {
                await createTeam({ name: trimmed, batchId, internIds: [...selected], groupManagerIds: managerIds });
            } else {
                const before = new Set(team.interns.map((i) => i.id));
                const added = [...selected].filter((id) => !before.has(id));
                const removed = [...before].filter((id) => !selected.has(id));
                if (trimmed !== team.name) await renameTeam(team.id, trimmed);
                if (added.length) await addTeamInterns(team.id, added);
                if (removed.length) await removeTeamInterns(team.id, removed);
                if (managerIds.join() !== managerIdsOf(team).join()) await setTeamManagers(team.id, managerIds);
            }
            addToast(`“${trimmed}” was saved.`, 'success', undefined, team ? 'Team updated' : 'Team created');
            onChanged();
            onClose();
        } catch (e) {
            fail(e, 'Save failed');
        } finally {
            setBusy(false);
        }
    };

    const remove = async () => {
        if (!team || busy) return;
        if (!confirmDelete) {
            setConfirmDelete(true);
            return;
        }
        setBusy(true);
        try {
            await deleteTeam(team.id);
            addToast(`“${team.name}” was deleted.`, 'success', undefined, 'Team deleted');
            onChanged();
            onClose();
        } catch (e) {
            fail(e, 'Delete failed');
        } finally {
            setBusy(false);
        }
    };

    const toggle = (id: string) =>
        setSelected((current) => {
            const next = new Set(current);
            if (!next.delete(id)) next.add(id);
            return next;
        });

    const matches = interns.filter((i) => i.name.toLowerCase().includes(search.trim().toLowerCase()));

    return (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4">
            <form
                onSubmit={submit}
                role="dialog"
                aria-modal="true"
                aria-labelledby="team-form-title"
                className="flex max-h-[90dvh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-t-[20px] bg-surface p-5 text-ink sm:rounded-[20px]"
            >
                <div className="flex items-center justify-between">
                    <h2 id="team-form-title" className="text-xl font-bold">
                        {team ? 'Edit team' : 'Create a team'}
                    </h2>
                    <button type="button" aria-label="Close" onClick={onClose} disabled={busy}>
                        <X className="size-5" />
                    </button>
                </div>
                <input
                    autoFocus
                    aria-label="Team name"
                    placeholder="Team name"
                    value={name}
                    maxLength={80}
                    onChange={(e) => setName(e.target.value)}
                    className="h-11 rounded-lg border border-grey-50 bg-transparent px-3 text-base"
                />
                <ManagerPicker team={team} selected={managerIds} onChange={setManagerIds} />
                <input
                    aria-label="Search interns"
                    placeholder={`Search interns (${selected.size} selected)`}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="h-11 rounded-lg border border-grey-50 bg-transparent px-3 text-base"
                />
                <ul className="min-h-24 shrink-0 max-h-56 overflow-y-auto">
                    {matches.map((intern) => (
                        <li key={intern.id}>
                            <label className="flex items-center gap-3 py-2 text-sm">
                                <input
                                    type="checkbox"
                                    checked={selected.has(intern.id)}
                                    disabled={!intern.active && !selected.has(intern.id)}
                                    onChange={() => toggle(intern.id)}
                                />
                                {intern.name}
                                {!intern.active && <span className="text-ink-500">(deactivated)</span>}
                            </label>
                        </li>
                    ))}
                    {matches.length === 0 && <li className="py-4 text-center text-sm text-ink-500">No interns found.</li>}
                </ul>
                {error && (
                    <p role="alert" className="text-sm text-red-600 dark:text-[#ff9ca0]">
                        {error}
                    </p>
                )}
                {confirmDelete && team && (
                    <p className="text-sm text-red-600 dark:text-[#ff9ca0]">
                        This permanently deletes the team ({team._count.tasks} linked tasks may be affected). Press again to confirm.
                    </p>
                )}
                <div className="flex justify-between gap-3">
                    {team ? (
                        <button type="button" onClick={remove} disabled={busy} className="text-sm font-semibold text-red-600 dark:text-[#ff9ca0]">
                            {confirmDelete ? 'Confirm delete' : 'Delete team'}
                        </button>
                    ) : (
                        <span />
                    )}
                    <button
                        type="submit"
                        disabled={busy}
                        className="h-11 rounded-[10px] bg-[#355ce4] px-6 font-semibold text-white disabled:opacity-60"
                    >
                        {busy ? 'Saving…' : team ? 'Save changes' : 'Create team'}
                    </button>
                </div>
            </form>
        </div>
    );
}