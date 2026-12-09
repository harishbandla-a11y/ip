import { fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import RecoveryObjectives from "./RecoveryObjectives";

const jobs = [{ id: "BK-1", name: "Sample job" }];

test("viewer can see jobs but cannot save configuration", async () => {
  const apiRequest = jest.fn().mockResolvedValue({ jobs, records: [] });
  render(<RecoveryObjectives apiRequest={apiRequest} canEdit={false} signedIn={true} />);
  await screen.findByRole("option", { name: /Sample job/ });
  expect(screen.getByText(/viewer account can read/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /save configuration/i })).toBeDisabled();
  expect(apiRequest).toHaveBeenCalledTimes(1);
});

test("admin saves targets and the table shows no invented measurements", async () => {
  let records = [];
  const apiRequest = jest.fn(async (url, options) => {
    if (options?.method === "PUT") {
      records = [{ job_id: "BK-1", job_name: "Sample job", ...JSON.parse(options.body), actual_rpo_minutes: null, actual_rto_minutes: null }];
    }
    if (options?.method === "DELETE") records = [];
    return { jobs, records };
  });
  render(<RecoveryObjectives apiRequest={apiRequest} canEdit={true} signedIn={true} />);
  await screen.findByRole("option", { name: /Sample job/ });
  fireEvent.change(screen.getByLabelText("Backup job", { exact: true }), { target: { value: "BK-1" } });
  fireEvent.change(screen.getByLabelText(/RPO target \(minutes\)/i), { target: { value: "60" } });
  fireEvent.click(screen.getByRole("button", { name: /save configuration/i }));
  const row = await screen.findByRole("row", { name: /Sample job/ });
  expect(within(row).getByText("60")).toBeInTheDocument();
  expect(within(row).getAllByText("—")).toHaveLength(3);
  fireEvent.click(within(row).getByRole("button", { name: /delete targets/i }));
  fireEvent.click(within(row).getByRole("button", { name: /confirm delete/i }));
  await screen.findByText("No recovery targets saved yet.");
});
