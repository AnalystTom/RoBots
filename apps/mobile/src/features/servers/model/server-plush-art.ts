import type { ShapeId } from "@norbert_bodziony/bloub";
import {
  AlphaType,
  ColorType,
  FilterMode,
  MipmapMode,
  type SkImage,
  Skia,
  type SkRuntimeEffect,
  TileMode,
} from "@shopify/react-native-skia";
import { Image } from "react-native";

const BODIES: Readonly<Record<ShapeId, number>> = {
  cercle: require("@norbert_bodziony/bloub/assets/forme-cercle.webp"),
  galet: require("@norbert_bodziony/bloub/assets/forme-galet.webp"),
  squircle: require("@norbert_bodziony/bloub/assets/forme-squircle.webp"),
  capsule: require("@norbert_bodziony/bloub/assets/forme-capsule.webp"),
  triangle: require("@norbert_bodziony/bloub/assets/forme-triangle.webp"),
  hexagone: require("@norbert_bodziony/bloub/assets/forme-hexagone.webp"),
  nuage: require("@norbert_bodziony/bloub/assets/forme-nuage.webp"),
  goutte: require("@norbert_bodziony/bloub/assets/forme-goutte.webp"),
  carre: require("@norbert_bodziony/bloub/assets/forme-carre.webp"),
  losange: require("@norbert_bodziony/bloub/assets/forme-losange.webp"),
  pentagone: require("@norbert_bodziony/bloub/assets/forme-pentagone.webp"),
  fantome: require("@norbert_bodziony/bloub/assets/forme-fantome.webp"),
  meduse: require("@norbert_bodziony/bloub/assets/forme-meduse.webp"),
  poulpe: require("@norbert_bodziony/bloub/assets/forme-poulpe.webp"),
};
const PIXEL_STEP = 32;
const MAX_SOURCES = 2;
const REDUCED_PIXELS = 384;
const MAX_ART = 32;

const TINT_SHADER = `
uniform shader image;
uniform shader ramp;
half4 main(float2 position) {
  half4 color = image.eval(position);
  if (color.a <= 0.0) return half4(0.0);
  half grey = clamp(color.r / color.a, 0.0, 1.0);
  half3 tinted = ramp.eval(float2(floor(grey * 255.0 + 0.5) + 0.5, 0.5)).rgb;
  return half4(tinted * color.a, color.a);
}`;

let tintEffect: SkRuntimeEffect | null | undefined;
function tint(): SkRuntimeEffect {
  tintEffect ??= Skia.RuntimeEffect.Make(TINT_SHADER);
  if (!tintEffect) throw new Error("The plush tint did not compile.");
  return tintEffect;
}

async function decode(module: number): Promise<SkImage> {
  const asset = Image.resolveAssetSource(module);
  if (!asset) throw new Error("A plush picture is not in the bundle.");
  const image = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(asset.uri));
  if (!image) throw new Error("A plush picture could not be decoded.");
  return image;
}

function resized(image: SkImage, width: number, height: number): SkImage {
  const surface = Skia.Surface.Make(width, height);
  if (!surface) throw new Error("The plush surface is unavailable.");
  surface
    .getCanvas()
    .drawImageRectOptions(
      image,
      Skia.XYWHRect(0, 0, image.width(), image.height()),
      Skia.XYWHRect(0, 0, width, height),
      FilterMode.Linear,
      MipmapMode.Linear,
      Skia.Paint(),
    );
  surface.flush();
  return surface.makeImageSnapshot();
}

function tintedGrey(grey: SkImage, hex: string): SkImage {
  const width = grey.width();
  const height = grey.height();
  const rampImage = Skia.Image.MakeImage(
    { width: 256, height: 1, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Opaque },
    Skia.Data.fromBytes(tintRamp(hex)),
    256 * 4,
  );
  const surface = Skia.Surface.Make(width, height);
  if (!rampImage || !surface) throw new Error("The plush tint is unavailable.");
  const paint = Skia.Paint();
  paint.setShader(
    tint().makeShaderWithChildren(
      [],
      [
        grey.makeShaderOptions(TileMode.Clamp, TileMode.Clamp, FilterMode.Nearest, MipmapMode.None),
        rampImage.makeShaderOptions(TileMode.Clamp, TileMode.Clamp, FilterMode.Nearest, MipmapMode.None),
      ],
    ),
  );
  surface.getCanvas().drawRect(Skia.XYWHRect(0, 0, width, height), paint);
  surface.flush();
  return surface.makeImageSnapshot();
}

function remember<T>(cache: Map<string, T>, key: string, value: T, limit: number): T {
  cache.delete(key);
  cache.set(key, value);
  const oldest = cache.keys().next().value;
  if (cache.size > limit && oldest !== undefined) cache.delete(oldest);
  return value;
}

const sources = new Map<string, Promise<SkImage>>();
function source(module: number, key: string): Promise<SkImage> {
  const cached = sources.get(key);
  if (cached) return remember(sources, key, cached, MAX_SOURCES);
  const loading = decode(module);
  loading.catch(() => sources.delete(key));
  return remember(sources, key, loading, MAX_SOURCES);
}

const reduced = new Map<ShapeId, Promise<SkImage>>();
function body(shape: ShapeId, pixels: number): Promise<SkImage> {
  if (pixels > REDUCED_PIXELS) return source(BODIES[shape], shape);
  const cached = reduced.get(shape);
  if (cached) return cached;
  const loading = source(BODIES[shape], shape).then((image) => resized(image, REDUCED_PIXELS, REDUCED_PIXELS));
  loading.catch(() => reduced.delete(shape));
  reduced.set(shape, loading);
  return loading;
}

export function plushPixels(size: number, scale: number): number {
  return Math.max(PIXEL_STEP, Math.ceil((size * scale) / PIXEL_STEP) * PIXEL_STEP);
}

const artKey = (shape: ShapeId, color: string, pixels: number) => `${shape}|${color}|${pixels}`;

const FUR_ALPHA = 16;
const FUR_SOURCE_SCALE = 1.6;

interface FurBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

const furBoxes = new Map<ShapeId, FurBox>();

function furBox(shape: ShapeId, image: SkImage): FurBox {
  const known = furBoxes.get(shape);
  if (known) return known;
  const width = image.width();
  const height = image.height();
  const pixels = image.readPixels(0, 0, {
    width,
    height,
    colorType: ColorType.RGBA_8888,
    alphaType: AlphaType.Unpremul,
  });
  if (!pixels) throw new Error("The plush body could not be read.");
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((pixels[(y * width + x) * 4 + 3] ?? 0) < FUR_ALPHA) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  const box =
    right < left
      ? { x: 0, y: 0, width: 1, height: 1 }
      : { x: left / width, y: top / height, width: (right + 1 - left) / width, height: (bottom + 1 - top) / height };
  furBoxes.set(shape, box);
  return box;
}

const furBodies = new Map<string, Promise<SkImage>>();

export function loadFurBody(shape: ShapeId, color: string, pixels: number): Promise<SkImage> {
  const key = artKey(shape, color, pixels);
  const cached = furBodies.get(key);
  if (cached) return remember(furBodies, key, cached, MAX_ART);
  const loading = body(shape, Math.ceil(pixels * FUR_SOURCE_SCALE)).then((grey) => {
    const box = furBox(shape, grey);
    const greyWidth = grey.width();
    const greyHeight = grey.height();
    const scale = pixels / Math.max(box.width, box.height);
    const width = box.width * scale;
    const height = box.height * scale;
    const surface = Skia.Surface.Make(pixels, pixels);
    if (!surface) throw new Error("The plush surface is unavailable.");
    surface
      .getCanvas()
      .drawImageRectOptions(
        grey,
        Skia.XYWHRect(box.x * greyWidth, box.y * greyHeight, box.width * greyWidth, box.height * greyHeight),
        Skia.XYWHRect((pixels - width) / 2, (pixels - height) / 2, width, height),
        FilterMode.Linear,
        MipmapMode.Linear,
        Skia.Paint(),
      );
    surface.flush();
    return tintedGrey(surface.makeImageSnapshot(), color);
  });
  loading.catch(() => furBodies.delete(key));
  return remember(furBodies, key, loading, MAX_ART);
}

const GREY = 0.55;
const TINT = { gamma: 0.6, sheen: 0.08 };
const toLinear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const toSrgb = (value: number) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);

function tintRamp(hex: string): Uint8Array {
  const value = Number.parseInt(hex.slice(1, 7), 16);
  const ink = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) => toLinear(channel / 255));
  const median = toLinear(GREY);
  const ramp = new Uint8Array(256 * 4);
  for (let grey = 0; grey < 256; grey += 1) {
    const light = (toLinear(grey / 255) / median) ** TINT.gamma;
    const sheen = TINT.sheen * Math.max(0, (grey / 255 - GREY) / (1 - GREY)) ** 2;
    for (let channel = 0; channel < 3; channel += 1) {
      const tinted = Math.min(1, (ink[channel] ?? 0) * light);
      ramp[grey * 4 + channel] = Math.round(toSrgb(tinted + (1 - tinted) * sheen) * 255);
    }
    ramp[grey * 4 + 3] = 255;
  }
  return ramp;
}

export function saturationMatrix(s: number): number[] {
  "worklet";
  return [
    0.213 + 0.787 * s,
    0.715 - 0.715 * s,
    0.072 - 0.072 * s,
    0,
    0,
    0.213 - 0.213 * s,
    0.715 + 0.285 * s,
    0.072 - 0.072 * s,
    0,
    0,
    0.213 - 0.213 * s,
    0.715 - 0.715 * s,
    0.072 + 0.928 * s,
    0,
    0,
    0,
    0,
    0,
    1,
    0,
  ];
}
