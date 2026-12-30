// Imágenes de un contrato: logo normalizado, pin del mapa y sello del emisor.
// Los tamaños son un contrato con campaign-assets (kind "marker") y con el mapa de la
// app. El pin de comercio replica assets/map/generate_featured_badges.py de patoapp.

import { getFreshAccessToken } from "./auth";
import type { PartyType } from "./commercialContracts";
import { supabase } from "./supabase";

const PATO_COLOR = "#006C67"; // brand.colors.teal en patoapp
const SCALE = 3;
const LOGO_SIDE = 600; // mínimo que acepta campaign-assets
const MIN_LOGO_SIDE = 120;

export type ContractImages = { logo: string; pin: string; seal: string | null };

function createCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("El navegador no pudo preparar la imagen.");
  context.imageSmoothingQuality = "high";
  return { canvas, context };
}

/** Carga un logo y le quita el margen transparente, para que ocupe todo su espacio. */
export async function loadLogo(source: File | string): Promise<HTMLCanvasElement> {
  const url = typeof source === "string" ? source : URL.createObjectURL(source);
  try {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = url;
    await image.decode().catch(() => {
      throw new Error("No se pudo leer el logo. Usa un PNG, JPG o WebP.");
    });
    const { naturalWidth: width, naturalHeight: height } = image;
    const { canvas, context } = createCanvas(width, height);
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, width, height).data;
    let [left, top, right, bottom] = [width, height, -1, -1];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (pixels[(y * width + x) * 4 + 3] < 8) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = y;
      }
    }
    if (right < 0) throw new Error("El logo está vacío: es completamente transparente.");
    const trimmed = createCanvas(right - left + 1, bottom - top + 1);
    if (Math.max(trimmed.canvas.width, trimmed.canvas.height) < MIN_LOGO_SIDE) {
      throw new Error(`El logo es muy pequeño: necesita al menos ${MIN_LOGO_SIDE} px en su lado mayor.`);
    }
    trimmed.context.drawImage(canvas, -left, -top);
    return trimmed.canvas;
  } finally {
    if (typeof source !== "string") URL.revokeObjectURL(url);
  }
}

function drawCentered(
  context: CanvasRenderingContext2D,
  logo: HTMLCanvasElement,
  center: number,
  ratio: number,
) {
  const width = logo.width * ratio;
  const height = logo.height * ratio;
  context.drawImage(logo, center - width / 2, center - height / 2, width, height);
}

function fillCircle(context: CanvasRenderingContext2D, center: number, radius: number, color: string) {
  context.fillStyle = color;
  context.beginPath();
  context.arc(center, center, radius, 0, Math.PI * 2);
  context.fill();
}

function normalizedLogo(logo: HTMLCanvasElement) {
  const { canvas, context } = createCanvas(LOGO_SIDE, LOGO_SIDE);
  drawCentered(context, logo, LOGO_SIDE / 2, LOGO_SIDE / Math.max(logo.width, logo.height));
  return canvas;
}

function merchantPin(logo: HTMLCanvasElement, background: string) {
  const { canvas, context } = createCanvas(56 * SCALE, 66 * SCALE);
  context.scale(SCALE, SCALE);
  const shape = (inset: number, color: string) => {
    context.fillStyle = color;
    context.beginPath();
    context.roundRect(inset, inset, 56 - inset * 2, 56 - inset * 2, 13 - inset);
    context.moveTo(19 + inset, 55 - inset);
    context.lineTo(37 - inset, 55 - inset);
    context.lineTo(28, 66 - inset * 1.5);
    context.closePath();
    context.fill();
  };
  shape(0, "rgba(28, 28, 30, 0.35)");
  shape(1, "#FFFFFF");
  context.fillStyle = background;
  context.beginPath();
  context.roundRect(4, 4, 48, 48, 9);
  context.fill();
  drawCentered(context, logo, 28, 42 / Math.max(logo.width, logo.height));
  return canvas;
}

function issuerPin(logo: HTMLCanvasElement, color: string) {
  const { canvas, context } = createCanvas(56 * SCALE, 74 * SCALE);
  context.scale(SCALE, SCALE);
  const drop = (inset: number, fill: string) => {
    const radius = 28 - inset;
    const tip = 74 - inset * 2;
    // Ángulo donde la recta que baja a la punta es tangente al círculo.
    const tangent = Math.acos(radius / (tip - 28));
    context.fillStyle = fill;
    context.beginPath();
    context.arc(28, 28, radius, Math.PI / 2 + tangent, Math.PI / 2 - tangent);
    context.lineTo(28, tip);
    context.closePath();
    context.fill();
  };
  drop(0, "#FFFFFF");
  drop(1.5, color);
  fillCircle(context, 28, 21, "#FFFFFF");
  // La diagonal del logo cabe en el disco: nunca se recortan sus esquinas.
  drawCentered(context, logo, 28, 39 / Math.hypot(logo.width, logo.height));
  return canvas;
}

function issuerSeal(logo: HTMLCanvasElement, color: string) {
  const { canvas, context } = createCanvas(28 * SCALE, 28 * SCALE);
  context.scale(SCALE, SCALE);
  fillCircle(context, 14, 14, color);
  fillCircle(context, 14, 12, "#FFFFFF");
  drawCentered(context, logo, 14, 22 / Math.hypot(logo.width, logo.height));
  return canvas;
}

/** Dibuja las imágenes del contrato como data URL: sirven de vista previa y se suben igual. */
export function drawContractImages(
  logo: HTMLCanvasElement,
  { partyType, planId, brandColor }: { partyType: PartyType; planId: string; brandColor: string },
): ContractImages {
  const png = (canvas: HTMLCanvasElement) => canvas.toDataURL("image/png");
  if (partyType === "merchant") {
    return { logo: png(normalizedLogo(logo)), pin: png(merchantPin(logo, brandColor || "#FFFFFF")), seal: null };
  }
  // Un Socio Oficial lleva siempre el color de Pato.
  const color = planId === "oficial" || !brandColor ? PATO_COLOR : brandColor;
  return { logo: png(normalizedLogo(logo)), pin: png(issuerPin(logo, color)), seal: png(issuerSeal(logo, color)) };
}

async function registerImage(content: string, kind: "modal" | "marker"): Promise<string> {
  const token = await getFreshAccessToken();
  if (!token) throw new Error("Tu sesión venció. Vuelve a iniciar sesión.");
  const { data, error } = await supabase.functions.invoke("campaign-assets", {
    body: { action: "register", kind, content_base64: content },
    headers: { Authorization: `Bearer ${token}` },
  });
  if (error) {
    const response = (error as { context?: unknown }).context;
    const detail = response instanceof Response ? await response.json().catch(() => null) : null;
    throw new Error(`No se pudo subir la imagen: ${detail?.error ?? error.message}`);
  }
  return (data as { asset_id: string }).asset_id;
}

export async function uploadContractImages(images: ContractImages) {
  const [logo_asset_id, pin_asset_id, seal_asset_id] = await Promise.all([
    registerImage(images.logo, "modal"),
    registerImage(images.pin, "marker"),
    images.seal ? registerImage(images.seal, "marker") : null,
  ]);
  return { logo_asset_id, pin_asset_id, seal_asset_id };
}
