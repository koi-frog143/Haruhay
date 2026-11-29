import { getWorkspaceSession } from '../../app/workspaceSession'

export function getSettings() {
  const session = getWorkspaceSession()
  return {
    property: {
      name: session?.properties[0]?.name ?? session?.applications[0]?.property_name ?? '',
      contact: session?.account.role === 'OWNER' ? session.account.contact : '',
      rooms: [...new Set(session?.rooms.map(room => room.label))],
    },
  }
}
