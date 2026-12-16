// カードの絵を Canvas に手続き的に描き、厚みのある札の 3D モデルにする。仮素材だが、ポップで読みやすい見た目にしておく
// 札は表、縁、裏で材質を分ける。表の絵は札ごと、縁と裏は全部の札で共有する
import { parseCard, rankLabel, suitSymbol, type CardId, type Suit } from "@cards/cards";
import {
  CanvasTexture,
  ExtrudeGeometry,
  Mesh,
  MeshStandardMaterial,
  Shape,
  SRGBColorSpace,
  Vector2,
  type BufferGeometry,
  type ExtrudeGeometryOptions,
} from "three";
import { CARD_H, CARD_T, CARD_W } from "./layout.ts";

export const FONT_FAMILY = '"M PLUS Rounded 1c", "Hiragino Maru Gothic ProN", "Hiragino Sans", sans-serif';

// 絵は 100×140 の座標で描き、テクスチャには PX 倍で焼く
const PX = 3;
const ART_W = 100;
const ART_H = 140;
const CORNER = 0.55;

const SUIT_COLORS: Record<Suit, string> = { S: "#2b2d42", H: "#ff4d6d", D: "#ff7b3a", C: "#3a506b" };

type Ctx = CanvasRenderingContext2D;

function text(ctx: Ctx, value: string, x: number, y: number, size: number, color: string, baseline: CanvasTextBaseline = "middle"): void {
  ctx.font = `800 ${size}px ${FONT_FAMILY}`;
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = baseline;
  ctx.fillText(value, x, y);
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function star(ctx: Ctx, cx: number, cy: number, points: number, outer: number, inner: number): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  ctx.closePath();
}

export function drawFace(ctx: Ctx, id: CardId): void {
  const card = parseCard(id);
  if (card.kind === "joker") {
    ctx.fillStyle = "#fff6d6";
    ctx.fillRect(0, 0, ART_W, ART_H);
    roundRect(ctx, 3, 3, ART_W - 6, ART_H - 6, 8);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffd166";
    ctx.stroke();
    star(ctx, ART_W / 2, ART_H / 2 + 6, 5, 34, 15);
    ctx.fillStyle = "#ff9f1c";
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    star(ctx, 22, 112, 5, 9, 4);
    ctx.fillStyle = "#4ecdc4";
    ctx.fill();
    star(ctx, 80, 30, 5, 8, 3.5);
    ctx.fillStyle = "#ff6b6b";
    ctx.fill();
    text(ctx, "JOKER", ART_W / 2, 9, 17, "#ff4d6d", "top");
    return;
  }

  const color = SUIT_COLORS[card.suit];
  const symbol = suitSymbol(card.suit);
  const rank = rankLabel(card.rank);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, ART_W, ART_H);
  roundRect(ctx, 3, 3, ART_W - 6, ART_H - 6, 8);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#e6e9f0";
  ctx.stroke();

  const corner = () => {
    text(ctx, rank, 16, 4, rank.length > 1 ? 24 : 28, color, "top");
    text(ctx, symbol, 16, 34, 20, color, "top");
  };
  corner();
  ctx.save();
  ctx.translate(ART_W, ART_H);
  ctx.rotate(Math.PI);
  corner();
  ctx.restore();

  if (card.rank >= 11) {
    ctx.beginPath();
    ctx.arc(ART_W / 2, ART_H / 2, 30, 0, Math.PI * 2);
    ctx.globalAlpha = 0.13;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.globalAlpha = 1;
    text(ctx, rank, ART_W / 2, ART_H / 2 + 2, 44, color);
  } else {
    text(ctx, symbol, ART_W / 2, ART_H / 2 + 2, card.rank === 1 ? 72 : 54, color);
  }
}

export function drawBack(ctx: Ctx): void {
  ctx.fillStyle = "#ff6b6b";
  ctx.fillRect(0, 0, ART_W, ART_H);
  ctx.fillStyle = "rgba(255, 255, 255, 0.32)";
  for (let x = 11; x < ART_W - 4; x += 13) {
    for (let y = 11; y < ART_H - 4; y += 13) {
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  roundRect(ctx, 7, 7, ART_W - 14, ART_H - 14, 8);
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(ART_W / 2, ART_H / 2, 20, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  text(ctx, "♠", ART_W / 2, ART_H / 2 + 1, 24, "#ff6b6b");
}

export function canvasTexture(width: number, height: number, draw: (ctx: Ctx) => void, anisotropy = 1): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) draw(ctx);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

function artTexture(draw: (ctx: Ctx) => void, anisotropy: number): CanvasTexture {
  return canvasTexture(ART_W * PX, ART_H * PX, (ctx) => {
    ctx.scale(PX, PX);
    draw(ctx);
  }, anisotropy);
}

export function roundedRectShape(width: number, height: number, radius: number): Shape {
  const x = -width / 2;
  const y = -height / 2;
  const shape = new Shape();
  shape.moveTo(x + radius, y);
  shape.lineTo(x + width - radius, y);
  shape.absarc(x + width - radius, y + radius, radius, -Math.PI / 2, 0, false);
  shape.lineTo(x + width, y + height - radius);
  shape.absarc(x + width - radius, y + height - radius, radius, 0, Math.PI / 2, false);
  shape.lineTo(x + radius, y + height);
  shape.absarc(x + radius, y + height - radius, radius, Math.PI / 2, Math.PI, false);
  shape.lineTo(x, y + radius);
  shape.absarc(x + radius, y + radius, radius, Math.PI, Math.PI * 1.5, false);
  return shape;
}

// 角の丸い板。上の面に材質 0、側面に 1、下の面に 2 を使う。上の面の絵は板の奥が絵の上になる
export function slabGeometry(width: number, depth: number, thickness: number, radius: number): BufferGeometry {
  const options: ExtrudeGeometryOptions = {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: 6,
    UVGenerator: {
      generateTopUV: (_geometry, vertices, a, b, c) =>
        [a, b, c].map((i) => new Vector2((vertices[i * 3] ?? 0) / width + 0.5, (vertices[i * 3 + 1] ?? 0) / depth + 0.5)),
      generateSideWallUV: () => [new Vector2(), new Vector2(), new Vector2(), new Vector2()],
    },
  };
  const geometry = new ExtrudeGeometry(roundedRectShape(width, depth, radius), options);
  // 押し出しの蓋は前半が下の面、後半が上の面なので、材質を分ける
  const [lid, sides] = geometry.groups;
  if (lid && sides) {
    const half = lid.count / 2;
    geometry.clearGroups();
    geometry.addGroup(lid.start + half, half, 0);
    geometry.addGroup(sides.start, sides.count, 1);
    geometry.addGroup(lid.start, half, 2);
  }
  // 形は xy 平面で作ったので、寝かせて y を上にし、厚みの中心を原点にする
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, -thickness / 2, 0);
  return geometry;
}

export class CardFactory {
  private geometry = slabGeometry(CARD_W, CARD_H, CARD_T, CORNER);
  private edge = new MeshStandardMaterial({ color: 0xf4f0e6, roughness: 0.75 });
  private backMaterial: MeshStandardMaterial;
  private faces = new Map<CardId, MeshStandardMaterial>();
  private anisotropy: number;

  constructor(anisotropy: number) {
    this.anisotropy = anisotropy;
    this.backMaterial = new MeshStandardMaterial({ map: artTexture(drawBack, anisotropy), roughness: 0.55 });
  }

  // 札ごとの表の材質。同じ札の 3D モデルが複数あっても共有する
  faceMaterial(id: CardId): MeshStandardMaterial {
    let material = this.faces.get(id);
    if (!material) {
      material = new MeshStandardMaterial({ map: artTexture((ctx) => drawFace(ctx, id), this.anisotropy), roughness: 0.55 });
      this.faces.set(id, material);
    }
    return material;
  }

  face(id: CardId): Mesh {
    return this.mesh([this.faceMaterial(id), this.edge, this.backMaterial]);
  }

  back(): Mesh {
    return this.mesh([this.backMaterial, this.edge, this.backMaterial]);
  }

  private mesh(materials: MeshStandardMaterial[]): Mesh {
    const mesh = new Mesh(this.geometry, materials);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  dispose(): void {
    this.geometry.dispose();
    this.edge.dispose();
    this.backMaterial.map?.dispose();
    this.backMaterial.dispose();
    for (const material of this.faces.values()) {
      material.map?.dispose();
      material.dispose();
    }
    this.faces.clear();
  }
}
