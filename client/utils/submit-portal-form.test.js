import submitPortalForm from "./submit-portal-form";

const createForm = (action, submit = jest.fn()) => {
  const form = document.createElement("form");
  if (action !== undefined) form.setAttribute("action", action);
  form.submit = submit;
  return form;
};
describe("submitPortalForm", () => {
  let consoleError;
  beforeEach(() => {
    consoleError = jest.spyOn(console, "error").mockImplementation();
  });
  afterEach(() => {
    consoleError.mockRestore();
  });
  it.each([
    ["https://portal.example/", "https://example.com"],
    ["https://portal.example/", "//example.com/logout"],
    ["https://portal.example/", "./login"],
    ["http://portal.example/", "http://example.com"],
  ])("allows submission from %s to %s", (page, action) => {
    const submit = jest.fn();
    expect(submitPortalForm(createForm(action, submit), page)).toBeNull();
    expect(submit).toHaveBeenCalledTimes(1);
  });
  it.each([
    ["http://example.com", "CP_MIXED_CONTENT"],
    ["http:example.com", "CP_MIXED_CONTENT"],
    ["https://[", "CP_INVALID_URL"],
    ["ftp://example.com", "CP_INVALID_URL"],
  ])("blocks %s before submission", (action, message) => {
    const submit = jest.fn();
    expect(
      submitPortalForm(createForm(action, submit), "https://portal.example/"),
    ).toBe(message);
    expect(submit).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.calls[0][0]).not.toContain(action);
  });
  it("uses the form action even when an input shadows the action property", () => {
    const submit = jest.fn();
    const form = createForm("http://example.com", submit);
    const input = document.createElement("input");
    input.name = "action";
    input.value = "https://example.com";
    form.appendChild(input);
    Object.defineProperty(form, "action", {value: input});
    expect(submitPortalForm(form, "https://portal.example/")).toBe(
      "CP_MIXED_CONTENT",
    );
    expect(submit).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalled();
  });
  it("handles a missing form", () => {
    expect(submitPortalForm(null)).toBe("CP_SUBMIT_FAILED");
    expect(consoleError).toHaveBeenCalledWith("Captive portal form is missing");
  });
  it.each(["https://example.com", "http://example.com"])(
    "checks the actual action when getAttribute is shadowed for %s",
    (action) => {
      const submit = jest.fn();
      const form = createForm(action, submit);
      const input = document.createElement("input");
      input.name = "getAttribute";
      form.appendChild(input);
      Object.defineProperty(form, "getAttribute", {value: input});
      const result = submitPortalForm(form, "https://portal.example/");
      expect(result).toBe(
        action.startsWith("https:") ? null : "CP_MIXED_CONTENT",
      );
      expect(submit).toHaveBeenCalledTimes(action.startsWith("https:") ? 1 : 0);
    },
  );
  it("handles a browser submission exception", () => {
    const form = createForm("https://example.com", () => {
      throw new Error("Submission failed");
    });
    expect(submitPortalForm(form)).toBe("CP_SUBMIT_FAILED");
    expect(consoleError).toHaveBeenCalledWith(
      "Captive portal form submission failed",
      expect.objectContaining({message: "Submission failed"}),
    );
  });
});
