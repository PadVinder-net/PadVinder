import { isEmailAddress, isWebsiteUrl, isWhatsappInviteUrl } from "@padvinder/contracts";
import { useState, type SubmitEvent } from "react";
import { FieldError, WideButton, labelClass } from "../login/form-parts";
import {
  TextField,
  invalidEmailMessage,
  invalidWebsiteMessage,
  invalidWhatsappLinkMessage,
  nameProblem,
} from "./field";

export type OrganizationFormValues = {
  name: string;
  contactEmail: string | null;
  adminEmail: string;
  /** Only in edit mode. */
  websiteUrl?: string | null;
  /** Only in edit mode. */
  whatsappCommunityUrl?: string | null;
};

export type OrganizationFormProps = {
  mode: "create" | "edit";
  /** Whether the name can be changed; without it the name shows as text. */
  canRename: boolean;
  initial?: {
    name: string;
    contactEmail: string | null;
    websiteUrl?: string | null;
    whatsappCommunityUrl?: string | null;
  };
  /**
   * Called with trimmed values; an empty contact address or link is `null`, and `adminEmail` is
   * `""` when editing.
   */
  onSubmit(values: OrganizationFormValues): void;
  pending: boolean;
  /** Messages from the server, in Dutch, per field. */
  fieldErrors?: Problems;
  /** A message from the server, in Dutch. */
  error?: string;
};

type Problems = {
  name?: string;
  contactEmail?: string;
  adminEmail?: string;
  websiteUrl?: string;
  whatsappCommunityUrl?: string;
};

const emptyIsNull = (value: string) => (value.trim() === "" ? null : value.trim());

export function OrganizationForm({
  mode,
  canRename,
  initial,
  onSubmit,
  pending,
  fieldErrors,
  error,
}: OrganizationFormProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [contactEmail, setContactEmail] = useState(initial?.contactEmail ?? "");
  const [adminEmail, setAdminEmail] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState(initial?.websiteUrl ?? "");
  const [whatsappCommunityUrl, setWhatsappCommunityUrl] = useState(
    initial?.whatsappCommunityUrl ?? "",
  );
  const [problems, setProblems] = useState<Problems>({});
  const nameIsEditable = mode === "create" || canRename;

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const values: OrganizationFormValues = {
      name: nameIsEditable ? name.trim() : (initial?.name ?? ""),
      contactEmail: contactEmail.trim() === "" ? null : contactEmail.trim(),
      adminEmail: mode === "create" ? adminEmail.trim() : "",
      ...(mode === "edit"
        ? {
            websiteUrl: emptyIsNull(websiteUrl),
            whatsappCommunityUrl: emptyIsNull(whatsappCommunityUrl),
          }
        : {}),
    };
    const found: Problems = {
      name: nameIsEditable ? nameProblem(values.name, "naam") : undefined,
      contactEmail:
        values.contactEmail !== null && !isEmailAddress(values.contactEmail)
          ? invalidEmailMessage
          : undefined,
      adminEmail:
        mode === "create" && !isEmailAddress(values.adminEmail) ? invalidEmailMessage : undefined,
      websiteUrl:
        values.websiteUrl && !isWebsiteUrl(values.websiteUrl) ? invalidWebsiteMessage : undefined,
      whatsappCommunityUrl:
        values.whatsappCommunityUrl && !isWhatsappInviteUrl(values.whatsappCommunityUrl)
          ? invalidWhatsappLinkMessage
          : undefined,
    };
    setProblems(found);
    if (Object.values(found).some(Boolean)) return;
    onSubmit(values);
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4 text-lg">
      {nameIsEditable ? (
        <TextField
          id="organization-name"
          name="name"
          label="Naam"
          value={name}
          onChange={setName}
          message={problems.name ?? fieldErrors?.name}
        />
      ) : (
        <div className="flex flex-col gap-2">
          <p className={`${labelClass} font-medium`}>Naam</p>
          <p>{initial?.name}</p>
        </div>
      )}
      <TextField
        id="organization-contact-email"
        name="contactEmail"
        type="email"
        label="Contactadres"
        hint="Het adres waar leden terechtkunnen als er iets niet klopt. Mag leeg blijven."
        value={contactEmail}
        onChange={setContactEmail}
        message={problems.contactEmail ?? fieldErrors?.contactEmail}
      />
      {mode === "edit" ? (
        <>
          <TextField
            id="organization-website"
            name="websiteUrl"
            type="url"
            label="Website"
            value={websiteUrl}
            onChange={setWebsiteUrl}
            message={problems.websiteUrl ?? fieldErrors?.websiteUrl}
          />
          <TextField
            id="organization-whatsapp-community"
            name="whatsappCommunityUrl"
            type="url"
            label="WhatsApp-community"
            hint="De uitnodigingslink uit WhatsApp. Alleen leden van de werkgroepen van deze organisatie zien hem in de app."
            value={whatsappCommunityUrl}
            onChange={setWhatsappCommunityUrl}
            message={problems.whatsappCommunityUrl ?? fieldErrors?.whatsappCommunityUrl}
          />
        </>
      ) : null}
      {mode === "create" ? (
        <TextField
          id="organization-admin-email"
          name="adminEmail"
          type="email"
          label="E-mailadres van de beheerder"
          hint="Heeft deze persoon nog geen account? Dan wordt het aangemaakt."
          value={adminEmail}
          onChange={setAdminEmail}
          message={problems.adminEmail ?? fieldErrors?.adminEmail}
        />
      ) : null}
      <FieldError id="organization-form-error" message={error} />
      <WideButton type="submit" pending={pending}>
        Bewaar
      </WideButton>
    </form>
  );
}
