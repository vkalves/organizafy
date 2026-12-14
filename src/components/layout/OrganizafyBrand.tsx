export function OrganizafyBrand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="silver-brand">
      <img src="/hotfy/h-192.png" alt="" aria-hidden="true" />
      {!compact && <span className="silver-text">Organizafy</span>}
    </span>
  );
}
