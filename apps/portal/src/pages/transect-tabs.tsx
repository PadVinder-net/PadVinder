import { NavLink } from "react-router";

export type TransectTab = "rounds" | "drains";

const TABS: { tab: TransectTab; label: string }[] = [
  { tab: "rounds", label: "Rondes" },
  { tab: "drains", label: "Putten" },
];

/**
 * Rondes and Putten under a transect's details. Each tab is a page of its own
 * (`/transects/{id}/rounds`, `/transects/{id}/drains`), so the address says which is open and
 * the back button returns to the other.
 */
export function TransectTabs({ transectId }: { transectId: string }) {
  return (
    <nav aria-label="Traject" className="mb-4 border-b border-border">
      <ul className="-mb-px flex gap-6">
        {TABS.map(({ tab, label }) => (
          <li key={tab}>
            <NavLink
              to={`/transects/${transectId}/${tab}`}
              className={({ isActive }) =>
                isActive
                  ? "inline-block border-b-4 border-primary px-1 py-2 text-lg font-bold"
                  : "inline-block border-b-4 border-transparent px-1 py-2 text-lg hover:border-muted-foreground"
              }
            >
              {label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
