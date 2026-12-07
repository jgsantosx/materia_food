import { createHash } from "node:crypto";

/**
 * Página do Swagger UI. Os assets vêm do jsDelivr com versão fixa e
 * Subresource Integrity (o navegador recusa arquivo alterado). O script inline
 * de inicialização é autorizado na CSP pelo seu hash SHA-256.
 */

const SWAGGER_UI_VERSION = "5.36.0";
const CDN_BASE = `https://cdn.jsdelivr.net/npm/swagger-ui-dist@${SWAGGER_UI_VERSION}`;
const CSS_INTEGRITY = "sha384-z/AtSaOHGn5MJ5auAHXUypohywlIWLBZo1jeGmhdpVIbCnFhxAH92cwdV41oyINc";
const JS_INTEGRITY = "sha384-fUpRgC19yPykTqzdrUbdAg8NTiu16NEKf9U12J+IJWCg8/1mEI8f2+PEIz60Wyd+";

function initScript(specUrl: string): string {
  return `window.addEventListener("load",function(){window.ui=SwaggerUIBundle({url:${JSON.stringify(
    specUrl,
  )},dom_id:"#swagger-ui",deepLinking:true,displayRequestDuration:true});});`;
}

export interface SwaggerUiPage {
  html: string;
  contentSecurityPolicy: string;
}

export function renderSwaggerUi(specUrl: string): SwaggerUiPage {
  const script = initScript(specUrl);
  const scriptHash = createHash("sha256").update(script).digest("base64");

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Food Commerce API — Documentação</title>
<link rel="stylesheet" href="${CDN_BASE}/swagger-ui.css" integrity="${CSS_INTEGRITY}" crossorigin="anonymous">
</head>
<body>
<div id="swagger-ui"></div>
<script src="${CDN_BASE}/swagger-ui-bundle.js" integrity="${JS_INTEGRITY}" crossorigin="anonymous"></script>
<script>${script}</script>
</body>
</html>`;

  const contentSecurityPolicy = [
    "default-src 'none'",
    `script-src https://cdn.jsdelivr.net 'sha256-${scriptHash}'`,
    "style-src https://cdn.jsdelivr.net 'unsafe-inline'",
    "img-src 'self' data: https://cdn.jsdelivr.net",
    "font-src https://cdn.jsdelivr.net",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");

  return { html, contentSecurityPolicy };
}
