import { apiErrorCode } from "@padvinder/api-client";
import { reportServerAnswer } from "../hooks/use-maintenance";

type ResponseInterceptable = {
  interceptors: {
    response: { use(fn: (response: Response) => Response | Promise<Response>): unknown };
  };
};

/** Feeds every answer of the generated client's queries and mutations to the maintenance state. */
export function registerMaintenanceInterceptor(client: ResponseInterceptable): void {
  client.interceptors.response.use(async (response) => {
    const code =
      response.status === 503
        ? await response
            .clone()
            .json()
            .then(
              (body: unknown) => apiErrorCode(body),
              () => null,
            )
        : null;
    reportServerAnswer(response.status, code);
    return response;
  });
}
