function initializeCharCounters(form) {
  form.querySelectorAll("textarea[data-char-limit]").forEach((textarea) => {
    const limit = parseInt(textarea.dataset.charLimit, 10);
    const counter = form.querySelector(`[data-char-counter="${textarea.id}"]`);
    if (!counter) return;

    const update = () => {
      const used = textarea.value.length;
      counter.textContent = `${used} / ${limit}`;
      counter.classList.toggle("text-red", used > limit);
      counter.classList.toggle("text-muted", used <= limit);
    };

    textarea.addEventListener("input", update);
    update();
  });
}

// showWhen: reveal a field only while another field has a given value. Hidden inputs are
// disabled so they are neither validated nor submitted.
// requiredWith: make a field required once another field has a value (e.g. a name + position pair).
function initializeConditionalFields(form) {
  const shown = form.querySelectorAll("[data-show-when-field]");
  const paired = form.querySelectorAll("[data-required-with]");
  if (!shown.length && !paired.length) return;

  // A checkbox only has a value while checked; a radio group (RadioNodeList) reports its checked value
  const controlValue = (name) => {
    const control = form.elements.namedItem(name);
    if (!control) return "";
    if (control.type === "checkbox") return control.checked ? control.value : "";
    return (control.value || "").trim();
  };

  const update = () => {
    shown.forEach((wrapper) => {
      const visible = controlValue(wrapper.dataset.showWhenField) === wrapper.dataset.showWhenValue;
      wrapper.classList.toggle("hidden", !visible);
      wrapper.querySelectorAll("input, select, textarea").forEach((el) => (el.disabled = !visible));
    });
    paired.forEach((wrapper) => {
      const required = controlValue(wrapper.dataset.requiredWith) !== "";
      wrapper.querySelectorAll("input, select, textarea").forEach((el) => (el.required = required));
    });
  };

  form.addEventListener("input", update);
  form.addEventListener("change", update);
  // form.reset() doesn't fire input/change; re-sync once the reset has applied
  form.addEventListener("reset", () => setTimeout(update, 0));
  update();
}

// liveOptionsUrl on radio-cards: replace the built-in (non-fixed) cards with the current list from
// the endpoint. On any failure the built-in cards stay. A choice already made is kept if still listed.
function buildRadioCard(name, id, option, required) {
  const card = document.createElement("label");
  card.htmlFor = id;
  card.className = "radio-card flex items-start gap-sm p-sm border-2 border-dark cursor-pointer";

  const input = document.createElement("input");
  input.type = "radio";
  input.id = id;
  input.name = name;
  input.value = option.value;
  input.required = required;
  input.className = "mt-1 h-5 w-5 shrink-0 border-2 border-dark focus:ring-2 focus:ring-blue";

  const text = document.createElement("span");
  text.className = "flex flex-col";
  const label = document.createElement("span");
  label.className = "text-dark";
  label.textContent = option.label || option.value;
  text.appendChild(label);

  if (option.description) {
    const description = document.createElement("span");
    description.id = `${id}-description`;
    description.className = "text-sm text-dark opacity-80 mt-xxs";
    description.textContent = option.description;
    input.setAttribute("aria-describedby", description.id);
    text.appendChild(description);
  }

  card.append(input, text);
  return card;
}

function initializeLiveOptions(form) {
  form.querySelectorAll("[data-live-options]").forEach(async (fieldset) => {
    try {
      const response = await fetch(fieldset.dataset.liveOptions, { headers: { Accept: "application/json" } });
      if (!response.ok) return;
      const { options } = await response.json();
      const valid = Array.isArray(options)
        ? options.filter((o) => o && typeof o.value === "string" && o.value.trim())
        : [];
      if (!valid.length) return;

      const grid = fieldset.querySelector("[data-radio-cards]");
      const firstInput = grid && grid.querySelector("input[type=radio]");
      if (!firstInput) return;
      const checked = grid.querySelector("input:checked");
      const checkedValue = checked ? checked.value : null;
      const firstFixed = grid.querySelector(".radio-card[data-fixed]");

      grid.querySelectorAll(".radio-card:not([data-fixed])").forEach((card) => card.remove());
      valid.forEach((option, i) => {
        const card = buildRadioCard(firstInput.name, `${fieldset.dataset.fieldId}-live-${i + 1}`, option, firstInput.required);
        if (option.value === checkedValue) card.querySelector("input").checked = true;
        grid.insertBefore(card, firstFixed);
      });
    } catch (error) {
      console.warn("Live options unavailable, keeping the built-in list");
    }
  });
}

// Field-level errors from the server ({ fieldErrors: { fieldName: message } }): each message is
// shown under its field, linked with aria-describedby and flagged with aria-invalid; the first
// invalid field gets focus. An error clears as soon as that field is edited.
const FIELD_ERROR_CLASS = "form-field-error";

function fieldControl(form, name) {
  const control = form.elements.namedItem(name);
  if (!control) return null;
  // Radio groups come back as a RadioNodeList; flag the first radio
  return control instanceof RadioNodeList ? control[0] : control;
}

function clearFieldError(control) {
  if (!control) return;
  const errorId = control.dataset.errorId;
  if (!errorId) return;
  const message = document.getElementById(errorId);
  if (message) message.remove();
  control.removeAttribute("aria-invalid");
  const describedBy = (control.getAttribute("aria-describedby") || "")
    .split(/\s+/)
    .filter((id) => id && id !== errorId);
  if (describedBy.length) control.setAttribute("aria-describedby", describedBy.join(" "));
  else control.removeAttribute("aria-describedby");
  delete control.dataset.errorId;
}

function clearFieldErrors(form) {
  form.querySelectorAll("[data-error-id]").forEach(clearFieldError);
}

// Returns the number of fields marked; messages for fields not on the form are ignored
function showFieldErrors(form, fieldErrors) {
  const marked = [];
  Object.entries(fieldErrors || {}).forEach(([name, text]) => {
    const control = fieldControl(form, name);
    if (!control || typeof text !== "string") return;
    clearFieldError(control);

    const errorId = `${form.id}-${control.id || name}-error`;
    const message = document.createElement("p");
    message.id = errorId;
    message.className = `${FIELD_ERROR_CLASS} text-sm text-red mt-xs`;
    message.textContent = text;
    const wrapper = control.closest(".form-field") || control.parentElement;
    wrapper.appendChild(message);

    control.setAttribute("aria-invalid", "true");
    const describedBy = (control.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
    control.setAttribute("aria-describedby", [errorId, ...describedBy].join(" "));
    control.dataset.errorId = errorId;
    marked.push(control);
  });

  // Focus the first invalid field in the order it appears on the form
  const first = Array.from(form.elements).find((el) => marked.includes(el));
  if (first) {
    first.focus({ preventScroll: true });
    first.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  return marked.length;
}

// Form submission handler
function initializeFormHandler(form) {
  const formId = form.id;

  // Skip if form already has our handler
  if (form.dataset.handlerInitialized === "true") {
    console.log("Form handler already initialized for:", formId);
    return;
  }

  console.log("Form handler initialized for:", formId);
  form.dataset.handlerInitialized = "true";
  initializeCharCounters(form);
  initializeConditionalFields(form);
  initializeLiveOptions(form);

  // A field's server error goes away once the person edits it
  const clearOnEdit = (event) => {
    if (event.target && event.target.dataset && event.target.dataset.errorId) clearFieldError(event.target);
  };
  form.addEventListener("input", clearOnEdit);
  form.addEventListener("change", clearOnEdit);

  // Keep the form's own fallback message, so a server detail shown once does not replace it for good
  const fallbackErrorEl = document.getElementById(formId + "-error");
  const fallbackErrorText = fallbackErrorEl && fallbackErrorEl.querySelector("p")
    ? fallbackErrorEl.querySelector("p").textContent.trim()
    : "";

  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    e.stopPropagation();

    console.log("Form submitting via JavaScript");

    // Normalize URL fields - add https:// if missing protocol
    const urlInputs = form.querySelectorAll('input[data-url-field]');
    urlInputs.forEach((input) => {
      const value = input.value.trim();
      if (value && !value.match(/^https?:\/\//i)) {
        input.value = "https://" + value;
      }
    });

    const submitBtn = form.querySelector('button[type="submit"]');
    const successEl = document.getElementById(formId + "-success");
    const errorEl = document.getElementById(formId + "-error");

    // Hide previous messages
    if (successEl) successEl.classList.add("hidden");
    if (errorEl) errorEl.classList.add("hidden");
    clearFieldErrors(form);

    if (!submitBtn) return;

    const showError = (text) => {
      if (!errorEl) return;
      const errorMsg = errorEl.querySelector("p");
      if (errorMsg) errorMsg.textContent = text || fallbackErrorText;
      errorEl.classList.remove("hidden");
      errorEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
    };

    // Disable submit button
    submitBtn.disabled = true;
    const originalText = submitBtn.textContent;
    submitBtn.textContent = "Submitting...";

    try {
      const formData = new FormData(form);
      const response = await fetch(form.action, {
        method: form.method,
        body: formData,
        headers: {
          Accept: "application/json",
        },
      });

      // A gateway or proxy error page is not JSON: treat it as a server error, not a crash
      let data = {};
      try {
        data = await response.json();
      } catch (parseError) {
        data = {};
      }

      if (response.ok) {
        if (successEl) {
          successEl.classList.remove("hidden");
          successEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
        form.reset();
      } else if (data.fieldErrors && showFieldErrors(form, data.fieldErrors) > 0) {
        // Each problem is shown next to its field; the alert only points to them
        if (errorEl) {
          const errorMsg = errorEl.querySelector("p");
          if (errorMsg) errorMsg.textContent = "Please correct the highlighted fields and submit again.";
          errorEl.classList.remove("hidden");
        }
      } else if (response.status >= 400 && response.status < 500 && Array.isArray(data.details) && data.details.length) {
        // Forms whose server returns only a list of problems
        showError(data.details.join(", "));
      } else {
        // Server or upstream failure: the form's own message, with its contact route
        console.error("Form submission failed with status", response.status);
        showError();
      }
    } catch (error) {
      // Network failure, or the request was blocked before reaching the server
      console.error("Form submission error:", error && error.name);
      showError();
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = originalText;
    }
  });
}

// Expose globally for dynamic forms
window.initializeFormHandler = initializeFormHandler;

// Initialize all forms on page load
document.addEventListener("DOMContentLoaded", function () {
  const forms = document.querySelectorAll("form[data-ajax-form]");
  forms.forEach(initializeFormHandler);
});
