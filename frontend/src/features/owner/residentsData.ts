import { workspaceResident, workspaceResidents } from '../../app/workspaceSession'

export type ResidentRecord = ReturnType<typeof workspaceResident>
export const getResidents = workspaceResidents
export const getCurrentResident = workspaceResident
export function getResident(id: string) { return getResidents().find(resident => resident.id === id) }
