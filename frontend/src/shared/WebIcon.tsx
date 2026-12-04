export type WebIconName = 'home' | 'logbook' | 'repair' | 'parcel' | 'wallet' | 'community'
  | 'profile' | 'residents' | 'property' | 'support' | 'settings' | 'announcement' | 'calendar' | 'receipt' | 'bell'

export function WebIcon({ name, tile = false }: { name: WebIconName; tile?: boolean }) {
  return <span className={tile ? 'web-icon-tile' : 'web-icon'} aria-hidden="true">
    <img src={`/assets/warm-editorial/${name}.svg`} alt="" />
  </span>
}
