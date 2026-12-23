import { getApiErrorMessage } from '../../services/onboarding.service';
import { getGroupManagers, type Team } from '../../services/team.service';
import { useAsync } from '../../page/cohort/useCohort';

const MAX_MANAGERS = 2;

const assigned = (team: Team) => (team.gpm ? [team.gpm, ...team.groupManagers] : team.groupManagers);

/** Lead first, no duplicates. */
export const managerIdsOf = (team: Team) => [...new Set(assigned(team).map((m) => m.id))];

export default function ManagerPicker({
    team,
    selected,
    onChange,
}: {
    team: Team | null;
    selected: string[];
    onChange: (ids: string[]) => void;
}) {
    const { data, error, reload } = useAsync(getGroupManagers);

    // Keep already-assigned (maybe deactivated) managers listed so they can be removed.
    const people = new Map([...(team ? assigned(team) : []), ...(data ?? [])].map((m) => [m.id, m]));

    return (
        <fieldset>
            <legend className="mb-1 text-sm font-semibold">
                Group Managers ({selected.length}/{MAX_MANAGERS})
            </legend>
            {error ? (
                <p role="alert" className="text-sm text-red-600 dark:text-[#ff9ca0]">
                    {getApiErrorMessage(error, 'Could not load Group Managers.')}{' '}
                    <button type="button" onClick={reload} className="underline">
                        Retry
                    </button>
                </p>
            ) : !data ? (
                <p className="text-sm text-ink-500">Loading…</p>
            ) : people.size === 0 ? (
                <p className="text-sm text-ink-500">No active Group Managers found.</p>
            ) : null}
            <ul className="max-h-32 overflow-y-auto">
                {[...people.values()].map((person) => {
                    const checked = selected.includes(person.id);
                    return (
                        <li key={person.id}>
                            <label className="flex items-center gap-3 py-1.5 text-sm">
                                <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={!checked && selected.length >= MAX_MANAGERS}
                                    onChange={() =>
                                        onChange(checked ? selected.filter((id) => id !== person.id) : [...selected, person.id])
                                    }
                                />
                                {person.username ?? person.email ?? 'Unnamed'}
                                {selected[0] === person.id && <span className="text-ink-500">(Lead)</span>}
                                {person.activeStatus === false && <span className="text-ink-500">(deactivated)</span>}
                            </label>
                        </li>
                    );
                })}
            </ul>
        </fieldset>
    );
}