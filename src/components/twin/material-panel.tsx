/**
 * Material selection. A pick is a *material identity* — manufacturer, SKU,
 * finish, fixings, supplier — not a swatch, so the same choice can leave here
 * as a schedule for a vendor.
 */
import { SURFACES_BY_KIND, SURFACE_LABEL, type SurfaceKey, type TwinElement } from "@/lib/twin-model";
import { tintFromColour } from "@/lib/material-tint";

export type MaterialIdentity = {
  id: string;
  display_name: string;
  category: string;
  trade: string | null;
  manufacturer: string | null;
  sku: string | null;
  colour: string | null;
  finish: string | null;
  supplier_name: string | null;
  physical: Record<string, unknown> | null;
  relationships: Record<string, unknown> | null;
  commercial: Record<string, unknown> | null;
};

export type Application = {
  id: string;
  twin_element_id: string | null;
  surface: string | null;
  material: MaterialIdentity | null;
};

const SURFACE_CATEGORIES: Record<SurfaceKey, string[]> = {
  floor: ["flooring", "stone", "tile"],
  walls: ["paint", "tile"],
  ceiling: ["paint"],
  cladding: ["cladding", "brick"],
  roof: ["roofing"],
  ground: ["paving", "stone"],
};

type Props = {
  element: TwinElement | null;
  materials: MaterialIdentity[];
  applications: Application[];
  onApply: (surface: SurfaceKey, materialId: string) => void;
  onClear: (applicationId: string) => void;
  busy?: boolean;
};

export function MaterialPanel({ element, materials, applications, onApply, onClear, busy }: Props) {
  if (!element) {
    return (
      <p className="text-sm text-muted-foreground">
        Select a room, the roof, or a yard in the model to choose its materials.
      </p>
    );
  }

  const surfaces = SURFACES_BY_KIND[element.kind] ?? [];
  if (!surfaces.length) {
    return <p className="text-sm text-muted-foreground">This element doesn’t carry materials yet.</p>;
  }

  return (
    <div className="space-y-8">
      {surfaces.map((surface) => {
        const applied = applications.find(
          (app) => app.twin_element_id === element.id && app.surface === surface,
        );
        const options = materials.filter((material) =>
          (SURFACE_CATEGORIES[surface] ?? []).includes(material.category),
        );

        return (
          <section key={surface}>
            <div className="flex items-baseline justify-between">
              <h3 className="text-sm font-medium">{SURFACE_LABEL[surface]}</h3>
              {applied && (
                <button
                  type="button"
                  onClick={() => onClear(applied.id)}
                  disabled={busy}
                  className="text-xs text-muted-foreground underline hover:text-foreground"
                >
                  Clear
                </button>
              )}
            </div>

            {applied?.material && (
              <div className="mt-3 rounded-md border border-border bg-muted/40 p-3 text-xs leading-relaxed">
                <p className="text-sm font-medium text-foreground">{applied.material.display_name}</p>
                <p className="text-muted-foreground">
                  {[applied.material.manufacturer, applied.material.sku].filter(Boolean).join(" · ")}
                </p>
                <p className="text-muted-foreground">
                  {[applied.material.colour, applied.material.finish].filter(Boolean).join(" · ")}
                </p>
                {applied.material.supplier_name && (
                  <p className="mt-1 text-muted-foreground">Supplier: {applied.material.supplier_name}</p>
                )}
              </div>
            )}

            <ul className="mt-3 grid grid-cols-2 gap-2">
              {options.map((material) => {
                const tint = tintFromColour(material.colour) ?? "#cfc6b8";
                const active = applied?.material?.id === material.id;
                return (
                  <li key={material.id}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onApply(surface, material.id)}
                      className={`w-full rounded-md border p-2 text-left transition-colors ${
                        active ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"
                      }`}
                    >
                      <span
                        className="block h-8 w-full rounded"
                        style={{ backgroundColor: tint }}
                        aria-hidden="true"
                      />
                      <span className="mt-2 block text-xs font-medium leading-tight">{material.display_name}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        {material.colour ?? material.category}
                      </span>
                    </button>
                  </li>
                );
              })}
              {!options.length && (
                <li className="col-span-2 text-xs text-muted-foreground">
                  No materials in the library for this surface yet.
                </li>
              )}
            </ul>
          </section>
        );
      })}
    </div>
  );
}