/**
 * Imagem do catálogo. O backend já entrega WebP redimensionado em dois tamanhos
 * (miniatura `.sm.webp` e grande), então usamos <img> com srcSet em vez do
 * otimizador do Next — evita processar duas vezes e funciona igual atrás do
 * reverse proxy. `loading="lazy"` por padrão; passe `priority` para a 1ª dobra.
 */
export function CatalogImage({
  url,
  thumbnailUrl,
  alt,
  sizes,
  className = "",
  priority = false,
}: {
  url: string;
  thumbnailUrl?: string | null;
  alt: string;
  sizes: string;
  className?: string;
  priority?: boolean;
}) {
  const srcSet = thumbnailUrl && thumbnailUrl !== url ? `${thumbnailUrl} 480w, ${url} 1280w` : undefined;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- imagens já otimizadas pelo backend (ver acima)
    <img
      src={thumbnailUrl ?? url}
      srcSet={srcSet}
      sizes={sizes}
      alt={alt}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : undefined}
      decoding="async"
      className={`object-cover ${className}`}
    />
  );
}
