import { Table, TableView } from "@tiptap/extension-table";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { ViewMutationRecord } from "@tiptap/pm/view";

/** 单元格在表格网格中的位置（考虑 rowspan/colspan 占位） */
type GridCell = {
  el: HTMLTableCellElement;
  row: number;
  col: number;
  colspan: number;
  rowspan: number;
};

function gridCells(table: HTMLTableElement): GridCell[] {
  const occupied: boolean[][] = [];
  const out: GridCell[] = [];
  const rows = Array.from(table.rows);
  rows.forEach((tr, r) => {
    occupied[r] = occupied[r] || [];
    let c = 0;
    for (const cell of Array.from(tr.cells)) {
      while (occupied[r][c]) c += 1;
      const colspan = Math.max(1, cell.colSpan || 1);
      const rowspan = Math.max(1, cell.rowSpan || 1);
      for (let i = 0; i < rowspan; i += 1) {
        occupied[r + i] = occupied[r + i] || [];
        for (let j = 0; j < colspan; j += 1) occupied[r + i][c + j] = true;
      }
      out.push({ el: cell, row: r, col: c, colspan, rowspan });
      c += colspan;
    }
  });
  return out;
}

function measureColumns(table: HTMLTableElement, cells: GridCell[], colCount: number): number[] {
  const widths = new Array<number>(colCount).fill(0);
  const cols = Array.from(table.querySelectorAll("colgroup col"));
  cols.forEach((col, i) => {
    if (i < colCount) widths[i] = col.getBoundingClientRect().width;
  });
  if (widths.some((w) => w <= 0)) {
    for (let c = 0; c < colCount; c += 1) {
      if (widths[c] > 0) continue;
      const single = cells.find((cell) => cell.col === c && cell.colspan === 1);
      if (single) widths[c] = single.el.getBoundingClientRect().width;
    }
  }
  const fallback = table.getBoundingClientRect().width / Math.max(1, colCount);
  return widths.map((w) => (w > 0 ? w : fallback));
}

const FROZEN_CELL_CLASS = "nb-frozen-cell";
const EDGE_X_CLASS = "nb-frozen-edge-x";
const EDGE_Y_CLASS = "nb-frozen-edge-y";

/**
 * 给表格应用「冻结行列」样式：
 * - 固定列：横向滚动时前 N 列吸附在左侧
 * - 固定行：纵向滚动时前 N 行吸附在顶部（滚动容器为表格包装层）
 */
export function applyFrozenStyles(
  table: HTMLTableElement,
  wrapper: HTMLElement | null,
  frozenRows: number,
  frozenCols: number,
): void {
  const cells = gridCells(table);
  for (const cell of cells) {
    cell.el.style.position = "";
    cell.el.style.left = "";
    cell.el.style.top = "";
    cell.el.style.zIndex = "";
    cell.el.classList.remove(FROZEN_CELL_CLASS, EDGE_X_CLASS, EDGE_Y_CLASS);
  }
  const rowCount = table.rows.length;
  const colCount = cells.reduce((m, c) => Math.max(m, c.col + c.colspan), 0);
  const r = Math.max(0, Math.min(Math.floor(frozenRows) || 0, Math.max(0, rowCount - 1)));
  const k = Math.max(0, Math.min(Math.floor(frozenCols) || 0, Math.max(0, colCount - 1)));

  if (wrapper) {
    wrapper.classList.toggle("tableWrapper--frozen-rows", r > 0);
    wrapper.style.maxHeight = r > 0 ? "340px" : "";
  }
  if (r <= 0 && k <= 0) return;

  const colWidths = measureColumns(table, cells, colCount);
  const colLeft: number[] = [0];
  for (let c = 1; c < colCount; c += 1) colLeft[c] = colLeft[c - 1] + colWidths[c - 1];
  const rowTop: number[] = [0];
  for (let i = 1; i < rowCount; i += 1) {
    rowTop[i] = rowTop[i - 1] + table.rows[i - 1].getBoundingClientRect().height;
  }

  for (const cell of cells) {
    const fr = cell.row < r;
    const fc = cell.col < k;
    if (!fr && !fc) continue;
    cell.el.classList.add(FROZEN_CELL_CLASS);
    cell.el.style.position = "sticky";
    if (fc) cell.el.style.left = `${colLeft[cell.col]}px`;
    if (fr) cell.el.style.top = `${rowTop[cell.row]}px`;
    cell.el.style.zIndex = fr && fc ? "4" : "3";
    if (fc && cell.col + cell.colspan === k) cell.el.classList.add(EDGE_X_CLASS);
    if (fr && cell.row + cell.rowspan === r) cell.el.classList.add(EDGE_Y_CLASS);
  }
}

/** 在 TableView 基础上叠加冻结行列布局，保留列宽拖拽能力 */
class FrozenTableView extends TableView {
  private resizeObserver: ResizeObserver | null = null;
  private applyScheduled = 0;

  constructor(node: ProseMirrorNode, cellMinWidth: number) {
    super(node, cellMinWidth);
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.scheduleApply());
      this.resizeObserver.observe(this.table);
    }
    this.scheduleApply();
  }

  private scheduleApply(): void {
    if (this.applyScheduled) return;
    this.applyScheduled = requestAnimationFrame(() => {
      this.applyScheduled = 0;
      const rows = Number(this.node.attrs.frozenRows) || 0;
      const cols = Number(this.node.attrs.frozenCols) || 0;
      applyFrozenStyles(this.table, this.dom, rows, cols);
    });
  }

  update(node: ProseMirrorNode): boolean {
    const ok = super.update(node);
    if (ok) this.scheduleApply();
    return ok;
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    if (super.ignoreMutation(mutation)) return true;
    // 冻结样式由本视图写入单元格，避免 ProseMirror 将其视为外部改动
    if (
      mutation.type === "attributes" &&
      (mutation.attributeName === "style" || mutation.attributeName === "class")
    ) {
      const target = mutation.target as HTMLElement;
      if (
        this.contentDOM.contains(target) &&
        (target.tagName === "TD" || target.tagName === "TH")
      ) {
        return true;
      }
    }
    return false;
  }

  destroy(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.applyScheduled) cancelAnimationFrame(this.applyScheduled);
    this.applyScheduled = 0;
  }
}

/** 支持冻结行列的表格节点（data-frozen-rows / data-frozen-cols 随 HTML 持久化） */
export const FrozenTable = Table.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      frozenRows: {
        default: 0,
        parseHTML: (element) => Number(element.getAttribute("data-frozen-rows")) || 0,
        renderHTML: (attributes) =>
          Number(attributes.frozenRows) > 0
            ? { "data-frozen-rows": String(Number(attributes.frozenRows)) }
            : {},
      },
      frozenCols: {
        default: 0,
        parseHTML: (element) => Number(element.getAttribute("data-frozen-cols")) || 0,
        renderHTML: (attributes) =>
          Number(attributes.frozenCols) > 0
            ? { "data-frozen-cols": String(Number(attributes.frozenCols)) }
            : {},
      },
    };
  },
});

export { FrozenTableView };
