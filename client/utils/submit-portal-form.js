import {t} from "ttag";
import logError from "./log-error";

const submitPortalForm = (form, pageUrl = window.location.href) => {
  if (!form) return t`CP_SUBMIT_FAILED`;
  const page = new URL(pageUrl);
  let destination;
  try {
    destination = new URL(form.action, page);
  } catch {
    return t`CP_INVALID_URL`;
  }
  if (!["http:", "https:"].includes(destination.protocol)) {
    return t`CP_INVALID_URL`;
  }
  if (page.protocol === "https:" && destination.protocol === "http:") {
    return t`CP_MIXED_CONTENT`;
  }
  try {
    form.submit();
    return null;
  } catch (error) {
    logError(error, "Captive portal form submission failed");
    return t`CP_SUBMIT_FAILED`;
  }
};

export default submitPortalForm;
