// @vitest-environment jsdom
import type { ComponentProps, MouseEvent } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { GuardedLink } from "./guarded-link";
import { UnsavedChangesProvider } from "./unsaved-changes-provider";

const { push, replace, navigated, link } = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  navigated: vi.fn(),
  link: { real: false },
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));

// Stands in for the parts of `Link` the guard relies on: modified clicks are
// left to the browser, and `onNavigate` can cancel a client-side navigation.
vi.mock("next/link", async () => {
  const { default: RealLink } = await vi.importActual<typeof import("next/link")>("next/link");
  const FakeLink = (
    props: Omit<ComponentProps<"a">, "href"> & {
      href: string;
      onNavigate?: (event: { preventDefault: () => void }) => void;
      replace?: boolean;
      scroll?: boolean;
    },
  ) => {
    const { onClick, onNavigate, href, ...rest } = props;
    // Not anchor attributes.
    delete rest.replace;
    delete rest.scroll;
    return (
      <a
        {...rest}
        href={href}
        onClick={(event: MouseEvent<HTMLAnchorElement>) => {
          onClick?.(event);
          const modified = event.metaKey || event.ctrlKey;
          event.preventDefault();
          if (modified) return;
          let cancelled = false;
          onNavigate?.({ preventDefault: () => (cancelled = true) });
          if (!cancelled) navigated(href);
        }}
      />
    );
  };
  return {
    default: (props: ComponentProps<typeof FakeLink>) =>
      link.real ? <RealLink {...props} /> : <FakeLink {...props} />,
  };
});

function Form({ dirty }: { dirty: boolean }) {
  useUnsavedChanges(dirty);
  return null;
}

function renderLink(dirty: boolean, props: Partial<ComponentProps<typeof GuardedLink>> = {}) {
  render(
    <UnsavedChangesProvider>
      <Form dirty={dirty} />
      <GuardedLink href="/dashboard/friends" {...props}>
        Friends
      </GuardedLink>
    </UnsavedChangesProvider>,
  );
  return screen.getByRole("link", { name: "Friends" });
}

const dialogGone = () =>
  waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/dashboard/profile");
});

describe("GuardedLink", () => {
  it("navigates without asking when clean", () => {
    fireEvent.click(renderLink(false));

    expect(navigated).toHaveBeenCalledWith("/dashboard/friends");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("asks when dirty, then returns focus to the link on Keep editing", async () => {
    const link = renderLink(true);

    fireEvent.click(link);
    expect(screen.getByRole("button", { name: "Keep editing" })).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    await dialogGone();

    await waitFor(() => expect(link).toHaveFocus());
    expect(navigated).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("pushes its href on Discard", async () => {
    fireEvent.click(renderLink(true));

    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await dialogGone();

    expect(push).toHaveBeenCalledWith("/dashboard/friends", { scroll: undefined });
    expect(replace).not.toHaveBeenCalled();
  });

  it("keeps the replace and scroll options on Discard", async () => {
    fireEvent.click(renderLink(true, { replace: true, scroll: false }));

    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await dialogGone();

    expect(replace).toHaveBeenCalledWith("/dashboard/friends", { scroll: false });
    expect(push).not.toHaveBeenCalled();
  });

  it("does not ask for a link to the current page", () => {
    fireEvent.click(renderLink(true, { href: "/dashboard/profile" }));

    expect(navigated).toHaveBeenCalledWith("/dashboard/profile");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("still calls the caller's onClick and respects its onNavigate cancel", () => {
    const onClick = vi.fn();
    const onNavigate = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());

    fireEvent.click(renderLink(true, { onClick, onNavigate }));

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(navigated).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});

// The real `Link` decides which clicks reach `onNavigate`, so the mock can't
// show this. It only handles clicks when a router is mounted.
describe("GuardedLink on a real Link", () => {
  const router = {
    push: vi.fn(() => Promise.resolve(true)),
    replace: vi.fn(() => Promise.resolve(true)),
    prefetch: vi.fn(() => Promise.resolve()),
    asPath: "/",
    isLocaleDomain: false,
  };
  // Records whether the click was left to the browser, then stops jsdom from
  // attempting the navigation itself.
  let leftToBrowser: boolean;
  function watchClick(event: Event) {
    leftToBrowser = !event.defaultPrevented;
    event.preventDefault();
  }

  beforeEach(() => {
    link.real = true;
    window.addEventListener("click", watchClick);
  });
  afterEach(() => {
    link.real = false;
    window.removeEventListener("click", watchClick);
  });

  function renderRealLink() {
    render(
      <RouterContext.Provider value={router as never}>
        <UnsavedChangesProvider>
          <Form dirty />
          <GuardedLink href="/dashboard/friends">Friends</GuardedLink>
        </UnsavedChangesProvider>
      </RouterContext.Provider>,
    );
    return screen.getByRole("link", { name: "Friends" });
  }

  it("asks on a plain click", () => {
    fireEvent.click(renderRealLink());

    expect(leftToBrowser).toBe(false);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(router.push).not.toHaveBeenCalled();
  });

  it.each(["metaKey", "ctrlKey", "shiftKey"])("leaves a %s click to the browser", (key) => {
    fireEvent.click(renderRealLink(), { [key]: true });

    expect(leftToBrowser).toBe(true);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});
