import type { DrawingObject, DrawingStyle } from '@tradiya/shared';

function cloneDrawing(d: DrawingObject): DrawingObject {
  return {
    ...d,
    points: d.points.map((p) => ({ ...p })),
    style: { ...d.style },
  };
}

export interface DrawingCommand {
  readonly description: string;
  execute(drawings: DrawingObject[]): DrawingObject[];
  undo(drawings: DrawingObject[]): DrawingObject[];
}

export class AddDrawingCommand implements DrawingCommand {
  readonly description = 'Add drawing';
  private readonly item: DrawingObject;

  constructor(drawing: DrawingObject) {
    this.item = cloneDrawing(drawing);
  }

  execute(drawings: DrawingObject[]): DrawingObject[] {
    const filtered = drawings.filter((d) => d.id !== this.item.id);
    return [...filtered, cloneDrawing(this.item)];
  }

  undo(drawings: DrawingObject[]): DrawingObject[] {
    return drawings.filter((d) => d.id !== this.item.id);
  }
}

export class RemoveDrawingCommand implements DrawingCommand {
  readonly description = 'Remove drawing';
  private readonly removed: DrawingObject;

  constructor(drawing: DrawingObject) {
    this.removed = cloneDrawing(drawing);
  }

  execute(drawings: DrawingObject[]): DrawingObject[] {
    return drawings.filter((d) => d.id !== this.removed.id);
  }

  undo(drawings: DrawingObject[]): DrawingObject[] {
    const filtered = drawings.filter((d) => d.id !== this.removed.id);
    return [...filtered, cloneDrawing(this.removed)];
  }
}

export class UpdateDrawingCommand implements DrawingCommand {
  readonly description = 'Update drawing';
  private readonly before: DrawingObject;
  private readonly after: DrawingObject;

  constructor(before: DrawingObject, after: DrawingObject) {
    this.before = cloneDrawing(before);
    this.after = cloneDrawing(after);
  }

  execute(drawings: DrawingObject[]): DrawingObject[] {
    return drawings.map((d) => (d.id === this.after.id ? cloneDrawing(this.after) : d));
  }

  undo(drawings: DrawingObject[]): DrawingObject[] {
    return drawings.map((d) => (d.id === this.before.id ? cloneDrawing(this.before) : d));
  }
}

export class ClearDrawingsCommand implements DrawingCommand {
  readonly description = 'Clear drawings';
  private readonly snapshot: DrawingObject[];

  constructor(drawings: DrawingObject[]) {
    this.snapshot = drawings.map(cloneDrawing);
  }

  execute(): DrawingObject[] {
    return [];
  }

  undo(): DrawingObject[] {
    return this.snapshot.map(cloneDrawing);
  }
}

export class DrawingManager {
  private drawings: DrawingObject[] = [];
  private selectedId: string | null = null;
  private undoStack: DrawingCommand[] = [];
  private redoStack: DrawingCommand[] = [];
  private nextZIndex = 1;

  setDrawings(drawings: DrawingObject[]): void {
    this.drawings = drawings.map(cloneDrawing);
    let maxZ = 0;
    for (let i = 0; i < this.drawings.length; i++) {
      if (this.drawings[i].zIndex > maxZ) maxZ = this.drawings[i].zIndex;
    }
    this.nextZIndex = maxZ + 1;
    if (this.selectedId && !this.drawings.some((d) => d.id === this.selectedId)) {
      this.selectedId = null;
    }
    this.undoStack = [];
    this.redoStack = [];
  }

  getDrawings(): DrawingObject[] {
    return this.drawings.map(cloneDrawing);
  }

  getDrawingsRef(): readonly DrawingObject[] {
    return this.drawings;
  }

  getDrawing(id: string): DrawingObject | null {
    const found = this.drawings.find((d) => d.id === id);
    return found ? cloneDrawing(found) : null;
  }

  allocateZIndex(): number {
    return this.nextZIndex++;
  }

  private executeCommand(cmd: DrawingCommand): void {
    this.drawings = cmd.execute(this.drawings);
    this.undoStack.push(cmd);
    this.redoStack = [];
  }

  addDrawing(drawing: DrawingObject): DrawingObject {
    const item = cloneDrawing(drawing);
    if (!item.zIndex) {
      item.zIndex = this.allocateZIndex();
    } else if (item.zIndex >= this.nextZIndex) {
      this.nextZIndex = item.zIndex + 1;
    }
    this.executeCommand(new AddDrawingCommand(item));
    return item;
  }

  removeDrawing(id: string): boolean {
    const existing = this.drawings.find((d) => d.id === id);
    if (!existing) return false;
    this.executeCommand(new RemoveDrawingCommand(existing));
    if (this.selectedId === id) {
      this.selectedId = null;
    }
    return true;
  }

  /**
   * Replaces a drawing with undo support. Pass `beforeSnapshot` if interactive drag
   * already mutated the live preview via `previewUpdate`.
   */
  updateDrawing(updated: DrawingObject, beforeSnapshot?: DrawingObject): boolean {
    const existing = beforeSnapshot ?? this.drawings.find((d) => d.id === updated.id);
    if (!existing) return false;
    this.executeCommand(new UpdateDrawingCommand(existing, updated));
    return true;
  }

  /**
   * Direct preview mutation during an interactive drag (does not push onto undo stack).
   */
  previewUpdate(updated: DrawingObject): void {
    const idx = this.drawings.findIndex((d) => d.id === updated.id);
    if (idx !== -1) {
      this.drawings[idx] = cloneDrawing(updated);
    }
  }

  updateDrawingStyle(id: string, partialStyle: Partial<DrawingStyle>): boolean {
    const existing = this.drawings.find((d) => d.id === id);
    if (!existing) return false;
    const next: DrawingObject = {
      ...cloneDrawing(existing),
      style: { ...existing.style, ...partialStyle },
    };
    this.executeCommand(new UpdateDrawingCommand(existing, next));
    return true;
  }

  clearDrawings(): void {
    if (this.drawings.length === 0) return;
    this.executeCommand(new ClearDrawingsCommand(this.drawings));
    this.selectedId = null;
  }

  selectDrawing(id: string | null): void {
    if (id === null) {
      this.selectedId = null;
      return;
    }
    if (this.drawings.some((d) => d.id === id)) {
      this.selectedId = id;
    }
  }

  getSelectedId(): string | null {
    return this.selectedId;
  }

  deleteSelected(): boolean {
    if (!this.selectedId) return false;
    return this.removeDrawing(this.selectedId);
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): boolean {
    const cmd = this.undoStack.pop();
    if (!cmd) return false;
    this.drawings = cmd.undo(this.drawings);
    this.redoStack.push(cmd);
    if (this.selectedId && !this.drawings.some((d) => d.id === this.selectedId)) {
      this.selectedId = null;
    }
    return true;
  }

  redo(): boolean {
    const cmd = this.redoStack.pop();
    if (!cmd) return false;
    this.drawings = cmd.execute(this.drawings);
    this.undoStack.push(cmd);
    if (this.selectedId && !this.drawings.some((d) => d.id === this.selectedId)) {
      this.selectedId = null;
    }
    return true;
  }
}
