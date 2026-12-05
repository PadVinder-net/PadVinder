import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@padvinder/ui";
import { Fragment } from "react";
import { Link } from "react-router";

/**
 * The path above a detail page: links up to its list, the last item the page itself. A link
 * carries no filters of the list; the browser's back button keeps them.
 */
export function PageBreadcrumb({ items }: { items: { label: string; to?: string }[] }) {
  return (
    <Breadcrumb className="mb-2">
      <BreadcrumbList className="text-base">
        {items.map((item, index) => (
          <Fragment key={`${index}:${item.label}`}>
            {index > 0 ? <BreadcrumbSeparator /> : null}
            <BreadcrumbItem>
              {item.to !== undefined && index < items.length - 1 ? (
                <BreadcrumbLink asChild>
                  <Link to={item.to}>{item.label}</Link>
                </BreadcrumbLink>
              ) : (
                <BreadcrumbPage>{item.label}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
