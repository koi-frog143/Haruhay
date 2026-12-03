import ResidentDialog from '../../shared/ResidentDialog'
import { residentServices } from './residentToolsData'

export default function ResidentTools({ onClose }: { onClose: () => void }) {
  return <ResidentDialog title="All services" onClose={onClose}>
    <div className="dialog-body">
      <ul className="dialog-list">{residentServices.map(item => <li key={item.href}>
        <a href={item.href} onClick={onClose}>{item.title}</a><small>{item.description}</small>
      </li>)}</ul>
    </div>
  </ResidentDialog>
}
