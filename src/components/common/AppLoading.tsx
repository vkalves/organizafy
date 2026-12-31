export function AppLoading({ label = "Carregando..." }: { label?: string }) {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background">
      <div className="animate-pulse text-muted-foreground">{label}</div>
    </div>
  );
}
