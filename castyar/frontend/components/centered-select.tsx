"use client";
import {
  Children,
  isValidElement,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { Dialog } from "./dialog";
import { Icon } from "./icon";

type Choice = { value: string; label: string; disabled: boolean };
function choices(children: ReactNode): Choice[] {
  return Children.toArray(children).flatMap((child) => {
    if (
      !isValidElement<{
        value?: string | number;
        children?: ReactNode;
        disabled?: boolean;
      }>(child)
    )
      return [];
    if (child.type !== "option") return choices(child.props.children);
    const label = Children.toArray(child.props.children).join("");
    return [
      {
        value: String(child.props.value ?? label),
        label,
        disabled: !!child.props.disabled,
      },
    ];
  });
}

/** Retains native change events and form values while presenting a centered picker. */
export function CenteredSelect({
  children,
  className = "",
  id,
  disabled,
  "data-testid": testId,
  ...props
}: ComponentProps<"select"> & { "data-testid"?: string }) {
  const generated = useId(),
    native = useRef<HTMLSelectElement>(null);
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(""),
    [title, setTitle] = useState("انتخاب کنید");
  const key = id || generated,
    options = choices(children);
  const current = String(props.value ?? props.defaultValue ?? "");
  const selected = options.find((option) => option.value === current);
  const normalize = (text: string) =>
    text.replace(/ي/g, "ی").replace(/ك/g, "ک").trim().toLocaleLowerCase("fa");
  const visible = options.filter((option) =>
    normalize(option.label).includes(normalize(query)),
  );
  function choose(value: string) {
    if (!native.current) return;
    native.current.value = value;
    native.current.dispatchEvent(new Event("change", { bubbles: true }));
    setOpen(false);
  }
  return (
    <>
      <select
        {...props}
        ref={native}
        id={key + "-native"}
        disabled={disabled}
        className="centered-select-native"
        tabIndex={-1}
        aria-hidden="true"
      >
        {children}
      </select>
      <button
        type="button"
        id={key}
        className={className + " centered-select-trigger"}
        disabled={disabled}
        aria-label={props["aria-label"]}
        aria-labelledby={props["aria-labelledby"]}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={key + "-picker"}
        data-testid={testId}
        onClick={() => {
          const label =
            props["aria-label"] ||
            document.querySelector<HTMLLabelElement>(
              `label[for="${CSS.escape(key)}"]`,
            )?.textContent ||
            selected?.label ||
            "انتخاب کنید";
          setTitle(label);
          setQuery("");
          setOpen(true);
        }}
      >
        <span>{selected?.label || options[0]?.label || "انتخاب کنید"}</span>
      </button>
      {open && (
        <Dialog
          id={key + "-picker"}
          open
          onClose={() => setOpen(false)}
          labelledBy={key + "-title"}
          closeAttribute="data-close-picker"
          wrapClass="centered-select-wrap"
          className="modal centered-select-dialog"
        >
          <div className="picker-heading">
            <span className="picker-symbol">
                <Icon name="chevron-down" />
            </span>
            <h3 id={key + "-title"}>{title}</h3>
            <button
              type="button"
              className="icon-btn"
              aria-label="بستن"
              onClick={() => setOpen(false)}
            >
              <Icon name="x" />
            </button>
          </div>
          {options.length > 8 && (
            <div className="picker-search">
              <Icon name="search" />
              <input
                className="input"
                aria-label="جستجو در گزینه‌ها"
                placeholder="جستجو در گزینه‌ها…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
          )}
          <div
            className="picker-options"
            role="listbox"
            aria-labelledby={key + "-title"}
            onKeyDown={(event) => {
              const buttons = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  "button:not(:disabled)",
                ),
              );
              const index = buttons.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              const next =
                event.key === "ArrowDown"
                  ? (index + 1) % buttons.length
                  : event.key === "ArrowUp"
                    ? (index - 1 + buttons.length) % buttons.length
                    : event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? buttons.length - 1
                        : -1;
              if (next >= 0 && buttons[next]) {
                event.preventDefault();
                buttons[next].focus();
              }
            }}
          >
            {visible.map((option) => (
              <button
                type="button"
                role="option"
                aria-selected={option.value === current}
                key={option.value}
                disabled={option.disabled}
                onClick={() => choose(option.value)}
              >
                <span>{option.label}</span>
                {option.value === current && <Icon name="check" />}
              </button>
            ))}
            {!visible.length && (
              <p className="picker-empty" role="status">
                گزینه‌ای پیدا نشد.
              </p>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
