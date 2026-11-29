export default function WorkspaceBrand({ href = '#/', className = '' }: { href?: string; className?: string }) {
  return <a className={'workspace-brand ' + className} href={href} aria-label="Haruhay home">
    <img src="/assets/brand/HaruhayFinalWebFallbackMark.png" width="32" height="32" alt="" />
    <img src="/assets/brand/HaruhayFinalWebFallbackWordmark.png" width="96" height="26" alt="Haruhay" />
  </a>
}
