import submitPortalForm from "./submit-portal-form";

jest.mock("./log-error");

describe("submitPortalForm", () => {
  it.each([
    ["https://portal.example/", "https://example.com"],
    ["https://portal.example/", "//example.com/logout"],
    ["https://portal.example/", "./login"],
    ["http://portal.example/", "http://example.com"],
  ])("allows submission from %s to %s", (page, action) => {
    const submit = jest.fn();
    expect(submitPortalForm({action, submit}, page)).toBeNull();
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["http://example.com", "CP_MIXED_CONTENT"],
    ["http:example.com", "CP_MIXED_CONTENT"],
    ["https://[", "CP_INVALID_URL"],
    ["ftp://example.com", "CP_INVALID_URL"],
  ])("blocks %s before submission", (action, message) => {
    const submit = jest.fn();
    expect(submitPortalForm({action, submit}, "https://portal.example/")).toBe(
      message,
    );
    expect(submit).not.toHaveBeenCalled();
  });

  it("handles a missing form", () => {
    expect(submitPortalForm(null)).toBe("CP_SUBMIT_FAILED");
  });

  it("handles a browser submission exception", () => {
    const form = {
      action: "https://example.com",
      submit() {
        throw new Error("Submission failed");
      },
    };
    expect(submitPortalForm(form)).toBe("CP_SUBMIT_FAILED");
  });
});
