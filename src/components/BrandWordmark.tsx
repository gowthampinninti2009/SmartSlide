export function BrandWordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`font-display font-bold tracking-tight whitespace-nowrap ${className}`}>
      <span className="text-white">Smart</span>
      <span className="text-red-500">Find</span>
    </span>
  );
}
