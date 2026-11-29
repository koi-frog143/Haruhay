import { maintenanceSnapshot, isArchived, maintenancePriority, maintenanceStatus, ticketTitle } from './maintenanceApi'

export function getAllMaintenanceTickets() {
  return maintenanceSnapshot().tickets.map(ticket => ({
    id: ticket.id,
    title: ticketTitle(ticket),
    ticketNumber: ticket.ticket_number,
    category: ticket.category_label,
    location: ticket.location,
    description: ticket.description,
    status: isArchived(ticket) ? 'Resolved' : ticket.status === 'SUBMITTED' ? 'Submitted' : ticket.status === 'ASSIGNED' ? 'Assigned' : 'In progress',
    workflowStatus: maintenanceStatus[ticket.status],
    workflowPriority: maintenancePriority[ticket.priority],
    priority: ticket.priority === 'ROUTINE' ? 'Normal' : 'High',
  }))
}

// The maintenance API scopes its records to the signed-in resident.
export const getMaintenanceTickets = getAllMaintenanceTickets
