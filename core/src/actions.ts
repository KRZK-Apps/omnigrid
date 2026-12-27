import type { GridAction, GridActionSurface } from "./types.js";

/** Stores UI-independent actions contributed by grid plugins. */
export class GridActionRegistry<T> {
    private readonly actions: Map<string, GridAction<T>> = new Map();
    private readonly onChange?: (surface: GridActionSurface, actions: GridAction<T>[]) => void;

    public constructor(onChange?: (surface: GridActionSurface, actions: GridAction<T>[]) => void) {
        this.onChange = onChange;
    }

    /** Registers or replaces an action and returns a cleanup callback. */
    public register(action: GridAction<T>): () => void {
        const previous: GridAction<T> | undefined = this.actions.get(action.id);
        this.actions.set(action.id, action);
        this.notifySurfaces(previous, action);

        return (): void => {
            if (this.actions.get(action.id) !== action) return;
            this.actions.delete(action.id);
            this.notifySurfaces(action);
        };
    }

    /** Returns actions registered for a UI surface in priority order. */
    public getActions(surface: GridActionSurface): GridAction<T>[] {
        return Array.from(this.actions.values())
            .filter((action: GridAction<T>) => action.surfaces.includes(surface))
            .sort((left: GridAction<T>, right: GridAction<T>) => (left.priority ?? 0) - (right.priority ?? 0));
    }

    public clear(): void {
        const surfaces: Set<GridActionSurface> = new Set(
            Array.from(this.actions.values()).flatMap((action: GridAction<T>) => action.surfaces),
        );
        this.actions.clear();
        surfaces.forEach((surface: GridActionSurface) => this.onChange?.(surface, []));
    }

    private notifySurfaces(...actions: Array<GridAction<T> | undefined>): void {
        const surfaces: Set<GridActionSurface> = new Set(
            actions.flatMap((action: GridAction<T> | undefined) => action?.surfaces ?? []),
        );
        surfaces.forEach((surface: GridActionSurface) => this.onChange?.(surface, this.getActions(surface)));
    }
}
