import {
  apiErrorCode,
  apiErrorIssues,
  useMe,
  useOrganizations,
  useUploadDrainImport,
} from "@padvinder/api-client";
import type { MeResponse } from "@padvinder/contracts";
import { apiErrorMessage, DrainImportUploadForm } from "@padvinder/ui";
import { useNavigate, useSearchParams } from "react-router";
import { LoadError } from "./load-error";
import { NotFoundPage } from "./not-found-page";

type Choice = { id: string; name: string };

/**
 * Step 1 of an import (`/drains/import`): choose the organization and the file. A platform admin
 * chooses among all organizations, an organization admin among theirs.
 */
export function DrainImportPage() {
  const me = useMe();
  if (!me.data) return null;
  return me.data.user.isPlatformAdmin ? (
    <AllOrganizations />
  ) : (
    <Upload organizations={administered(me.data)} />
  );
}

function administered(me: MeResponse): Choice[] {
  return [...me.organizationAdminOf].sort((a, b) => a.name.localeCompare(b.name, "nl"));
}

function AllOrganizations() {
  const organizations = useOrganizations();
  if (organizations.error) return <LoadError onRetry={() => void organizations.refetch()} />;
  if (!organizations.data)
    return (
      <main className="mx-auto max-w-3xl p-4">
        <p className="text-lg">Laden…</p>
      </main>
    );
  return (
    <Upload
      organizations={[...organizations.data.organizations].sort((a, b) =>
        a.name.localeCompare(b.name, "nl"),
      )}
    />
  );
}

function Upload({ organizations }: { organizations: Choice[] }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const upload = useUploadDrainImport();
  const requested = params.get("organization");
  const organizationId = organizations.some((organization) => organization.id === requested)
    ? requested!
    : (organizations[0]?.id ?? null);
  if (organizationId === null) return <NotFoundPage />;

  const code = apiErrorCode(upload.error);
  const issues = code === "invalid_drain_file" ? apiErrorIssues(upload.error) : [];
  return (
    <main className="mx-auto max-w-3xl p-4">
      <h1 className="mb-4 text-2xl font-bold">Putten importeren</h1>
      <DrainImportUploadForm
        organizations={organizations}
        organizationId={organizationId}
        onOrganizationChange={(id) =>
          setParams(
            (current) => {
              const next = new URLSearchParams(current);
              next.set("organization", id);
              return next;
            },
            { replace: true },
          )
        }
        pending={upload.isPending}
        error={upload.error && code !== "invalid_drain_file" ? apiErrorMessage(code) : null}
        issues={issues}
        onSubmit={({ file, srid }) =>
          upload.mutate(
            { organizationId, file, srid },
            { onSuccess: (drainImport) => void navigate(`/drains/imports/${drainImport.id}`) },
          )
        }
      />
    </main>
  );
}
