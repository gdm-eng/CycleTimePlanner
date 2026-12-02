import { getNodesBounds, type Node } from '@xyflow/react';
import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { downloadDataUrl, safeName } from './download';

// 画面側のコンポーネントが自分の要素を登録しておく
let getFlowNodes: (() => Node[]) | null = null;
let getChartSvg: (() => SVGSVGElement | null) | null = null;
let getChartScroll: (() => HTMLDivElement | null) | null = null;

export function registerFlowExporter(fn: () => Node[]) {
  getFlowNodes = fn;
}
export function registerChartElement(svg: () => SVGSVGElement | null, scroll: () => HTMLDivElement | null) {
  getChartSvg = svg;
  getChartScroll = scroll;
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

export async function chartToPng(): Promise<string> {
  const scroll = getChartScroll?.();
  if (scroll && scroll.scrollLeft !== 0) {
    scroll.scrollLeft = 0;
    scroll.dispatchEvent(new Event('scroll'));
    await nextFrame();
  }
  const svg = getChartSvg?.();
  if (!svg) throw new Error('タイムチャートがまだ表示されていません。下のパネルを「タイムチャート」タブにしてください');
  return toPng(svg as unknown as HTMLElement, { backgroundColor: '#ffffff', pixelRatio: 2 });
}

export async function flowToPng(): Promise<string> {
  const nodes = getFlowNodes?.() ?? [];
  const viewport = document.querySelector<HTMLElement>('.react-flow__viewport');
  if (!viewport || nodes.length === 0) throw new Error('フローがありません');
  const b = getNodesBounds(nodes);
  const pad = 40;
  const w = Math.ceil(b.width + pad * 2);
  const h = Math.ceil(b.height + pad * 2);
  return toPng(viewport, {
    backgroundColor: '#ffffff',
    width: w,
    height: h,
    pixelRatio: 2,
    style: {
      width: `${w}px`,
      height: `${h}px`,
      transform: `translate(${pad - b.x}px, ${pad - b.y}px) scale(1)`,
    },
  });
}

export async function exportChartPng(name: string) {
  downloadDataUrl(await chartToPng(), `${safeName(name)}_タイムチャート.png`);
}

export async function exportFlowPng(name: string) {
  downloadDataUrl(await flowToPng(), `${safeName(name)}_フロー.png`);
}

function imageSize(dataUrl: string): Promise<{ w: number; h: number }> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = rej;
    img.src = dataUrl;
  });
}

/** 1ページ目にタイムチャート、2ページ目にフロー図（A3横）。文字は画像に含まれる */
export async function exportPdf(name: string) {
  const chart = await chartToPng();
  let flow: string | null = null;
  try {
    flow = await flowToPng();
  } catch {
    flow = null;
  }
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a3' });
  const pw = pdf.internal.pageSize.getWidth();
  const ph = pdf.internal.pageSize.getHeight();
  const m = 10;
  const place = async (url: string) => {
    const { w, h } = await imageSize(url);
    const s = Math.min((pw - 2 * m) / w, (ph - 2 * m) / h);
    pdf.addImage(url, 'PNG', m, m, w * s, h * s);
  };
  await place(chart);
  if (flow) {
    pdf.addPage('a3', 'landscape');
    await place(flow);
  }
  pdf.save(`${safeName(name)}.pdf`);
}
