import type { Meta, StoryObj } from "@storybook/react-vite";
import { DrainImportUploadForm } from "./drain-import-upload-form";

const collection = (crs: boolean) =>
  JSON.stringify({
    type: "FeatureCollection",
    ...(crs ? { crs: { type: "name", properties: { name: "urn:ogc:def:crs:EPSG::28992" } } } : {}),
    features: Array.from({ length: 24 }, (_, i) => ({
      type: "Feature",
      properties: { id: `VBS-${i + 1}` },
      geometry: { type: "Point", coordinates: [138000 + i, 455000 + i] },
    })),
  });

const meta = {
  title: "DrainImportUploadForm",
  component: DrainImportUploadForm,
  args: {
    organizations: [],
    organizationId: "organization-1",
    onOrganizationChange: () => {},
    pending: false,
    error: null,
    issues: [],
    onSubmit: () => {},
  },
  parameters: { visualViewport: { width: 1024, height: 768 } },
} satisfies Meta<typeof DrainImportUploadForm>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {};
export const FromFile: Story = {
  args: {
    organizations: [
      { id: "organization-1", name: "Paddentrek Voorbeeldstad" },
      { id: "organization-2", name: "Paddenwerkgroep Fictiefdorp" },
    ],
    defaultFile: new File([collection(true)], "putten-voorbeeldstad.geojson"),
  },
};
export const ChooseSystem: Story = {
  args: { defaultFile: new File([collection(false)], "putten-voorbeeldstad.geojson") },
};
export const Refused: Story = {
  args: {
    defaultFile: new File([collection(true)], "putten-voorbeeldstad.geojson"),
    issues: [
      { path: "features.2.properties.id", code: "missing_id" },
      { path: "features.5.properties.id", code: "duplicate_id" },
      { path: "features.9.geometry", code: "outside_netherlands" },
    ],
  },
};
