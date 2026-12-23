import { z } from 'zod';
import { apiClient } from '../api/apiClient';

/* Mirrors the backend's `userSafeSelect` and `teamInclude`. */
const teamUserSchema = z.object({
    id: z.string(),
    username: z.string().nullish(),
    email: z.string().nullish(),
    photoUrl: z.string().nullish(),
    activeStatus: z.boolean().nullish(),
});

const teamSchema = z.object({
    id: z.string(),
    name: z.string(),
    batchId: z.string(),
    gpm: teamUserSchema.nullish(),
    groupManagers: z.array(teamUserSchema).default([]),
    interns: z.array(teamUserSchema).default([]),
    _count: z.object({ interns: z.number(), tasks: z.number() }),
});

const teamsPageSchema = z.object({
    teams: z.array(teamSchema),
    pagination: z.object({ totalPages: z.number() }),
});

export type TeamUser = z.infer<typeof teamUserSchema>;
export type Team = z.infer<typeof teamSchema>;

interface ApiEnvelope {
    data: unknown;
}

const teamUrl = (teamId: string) => `/teams/${encodeURIComponent(teamId)}`;

/** GET /teams?batchId= — every page, so no team is silently dropped. */
export async function getTeamsByBatch(batchId: string, signal?: AbortSignal): Promise<Team[]> {
    const teams: Team[] = [];
    let page = 1;
    let totalPages = 1;
    do {
        const { data } = await apiClient.get<ApiEnvelope>('/teams', {
            params: { batchId, page, limit: 100 },
            signal,
        });
        const parsed = teamsPageSchema.parse(data.data);
        teams.push(...parsed.teams);
        totalPages = parsed.pagination.totalPages;
        page += 1;
    } while (page <= totalPages);
    return teams;
}

/** GET /teams/group-managers: active GPMs (HR/ADMIN). */
export async function getGroupManagers(signal?: AbortSignal): Promise<TeamUser[]> {
    const { data } = await apiClient.get<ApiEnvelope>('/teams/group-managers', { signal });
    return z.array(teamUserSchema).parse(data.data);
}

/** Replaces the manager set: assign, swap or unassign. First id is the lead; [] clears all. */
export async function setTeamManagers(teamId: string, ids: string[]): Promise<Team> {
    const { data } = await apiClient.patch<ApiEnvelope>(teamUrl(teamId), {
        groupManagerIds: ids,
        gpmId: ids[0] ?? null,
    });
    return teamSchema.parse(data.data);
}

export async function createTeam(input: {
    name: string;
    batchId: string;
    internIds?: string[];
    groupManagerIds?: string[];
}): Promise<Team> {
    const { data } = await apiClient.post<ApiEnvelope>('/teams', input);
    return teamSchema.parse(data.data);
}

export async function renameTeam(teamId: string, name: string): Promise<Team> {
    const { data } = await apiClient.patch<ApiEnvelope>(teamUrl(teamId), { name });
    return teamSchema.parse(data.data);
}

export async function addTeamInterns(teamId: string, internIds: string[]): Promise<Team> {
    const { data } = await apiClient.post<ApiEnvelope>(`${teamUrl(teamId)}/interns`, { internIds });
    return teamSchema.parse(data.data);
}

export async function removeTeamInterns(teamId: string, internIds: string[]): Promise<Team> {
    const { data } = await apiClient.delete<ApiEnvelope>(`${teamUrl(teamId)}/interns`, { data: { internIds } });
    return teamSchema.parse(data.data);
}

export async function deleteTeam(teamId: string): Promise<void> {
    await apiClient.delete(teamUrl(teamId));
}