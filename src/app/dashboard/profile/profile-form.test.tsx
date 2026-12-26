// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GuardedLink } from "@/components/guarded-link";
import { UnsavedChangesProvider } from "@/components/unsaved-changes-provider";
import { removeProfilePhoto, updateDisplayName, uploadProfilePhoto } from "./actions";
import { ProfileForm } from "./profile-form";

vi.mock("./actions", () => ({
  updateDisplayName: vi.fn(),
  uploadProfilePhoto: vi.fn(),
  removeProfilePhoto: vi.fn(),
}));

const refresh = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push }) }));

const mockUpdateName = vi.mocked(updateDisplayName);
const mockUpload = vi.mocked(uploadProfilePhoto);
const mockRemove = vi.mocked(removeProfilePhoto);

const photoUrl = "https://example.com/photo.png";

function renderForm({
  displayName = "Ada",
  avatarUrl = photoUrl,
}: { displayName?: string | null; avatarUrl?: string | null } = {}) {
  return render(<ProfileForm initialDisplayName={displayName} initialAvatarUrl={avatarUrl} />, {
    wrapper: UnsavedChangesProvider,
  });
}

function unloadPrevented() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("ProfileForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows a live character counter for the name", () => {
    renderForm({ displayName: null });
    expect(screen.getByText("0/40")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "Grace" } });

    expect(screen.getByText("5/40")).toBeInTheDocument();
  });

  it("previews how friends see the name as it's typed, before saving", () => {
    renderForm({ displayName: "Ada", avatarUrl: null });
    const preview = screen.getByRole("region", { name: "How friends see you" });
    expect(preview).toHaveTextContent("Ada");

    const input = screen.getByLabelText("Display name");
    fireEvent.change(input, { target: { value: "Grace" } });
    expect(preview).toHaveTextContent("Grace");

    // A blank name previews as the stand-in friends would see.
    fireEvent.change(input, { target: { value: "   " } });
    expect(preview).toHaveTextContent("Mystery player");
    expect(mockUpdateName).not.toHaveBeenCalled();
  });

  it("announces the remaining name length to screen readers only near the limit", () => {
    const { container } = renderForm({ displayName: null });
    const liveRegion = container.querySelector('[aria-live="polite"]');
    expect(liveRegion).toHaveClass("sr-only");
    expect(liveRegion).toBeEmptyDOMElement();

    const input = screen.getByLabelText("Display name");
    fireEvent.change(input, { target: { value: "a".repeat(29) } });
    expect(liveRegion).toBeEmptyDOMElement();

    fireEvent.change(input, { target: { value: "a".repeat(30) } });
    expect(liveRegion).toHaveTextContent("10 characters left.");

    fireEvent.change(input, { target: { value: "a".repeat(39) } });
    expect(liveRegion).toHaveTextContent("1 character left.");

    fireEvent.change(input, { target: { value: "a".repeat(40) } });
    expect(liveRegion).toHaveTextContent("Character limit reached.");
  });

  it("saves the name trimmed and refreshes the route", async () => {
    mockUpdateName.mockResolvedValue({ ok: true, displayName: "Grace Hopper" });
    renderForm();

    const saveButton = screen.getByRole("button", { name: "Save name" });
    // Unchanged name: unavailable, but via aria-disabled so it stays focusable.
    expect(saveButton).toHaveAttribute("aria-disabled", "true");
    expect(saveButton).not.toBeDisabled();
    fireEvent.click(saveButton);
    expect(mockUpdateName).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Display name"), {
      target: { value: "  Grace Hopper  " },
    });
    fireEvent.click(saveButton);

    expect(await screen.findByText("Saved! Friends now see you as Grace Hopper.")).toHaveAttribute(
      "role",
      "status",
    );
    expect(mockUpdateName).toHaveBeenCalledWith("  Grace Hopper  ");
    expect(screen.getByLabelText("Display name")).toHaveValue("Grace Hopper");
    expect(refresh).toHaveBeenCalled();
  });

  it("keeps focus on Save name while saving and after the save succeeds", async () => {
    let resolveSave: (value: Awaited<ReturnType<typeof updateDisplayName>>) => void = () => {};
    mockUpdateName.mockReturnValue(new Promise((resolve) => (resolveSave = resolve)));
    renderForm();

    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "Grace" } });
    const saveButton = screen.getByRole("button", { name: "Save name" });
    saveButton.focus();
    fireEvent.click(saveButton);

    await waitFor(() => expect(saveButton).toHaveAttribute("aria-disabled", "true"));
    expect(saveButton).not.toBeDisabled();
    expect(saveButton).toHaveFocus();

    resolveSave({ ok: true, displayName: "Grace" });
    await screen.findByText("Saved! Friends now see you as Grace.");
    // The saved name now matches the input, so the button is unavailable but still focused.
    expect(saveButton).toHaveAttribute("aria-disabled", "true");
    expect(saveButton).not.toBeDisabled();
    expect(saveButton).toHaveFocus();
  });

  it("keeps focus on Save name when the save fails", async () => {
    mockUpdateName.mockResolvedValue({ ok: false, error: "Something went wrong. Try again." });
    renderForm();

    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "Grace" } });
    const saveButton = screen.getByRole("button", { name: "Save name" });
    saveButton.focus();
    fireEvent.click(saveButton);

    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong.");
    expect(saveButton).not.toHaveAttribute("aria-disabled");
    expect(saveButton).toHaveFocus();
  });

  it("clears the name by saving an empty value", async () => {
    mockUpdateName.mockResolvedValue({ ok: true, displayName: null });
    renderForm();

    fireEvent.click(screen.getByRole("button", { name: "Clear name" }));

    await waitFor(() => expect(screen.getByLabelText("Display name")).toHaveValue(""));
    expect(mockUpdateName).toHaveBeenCalledWith("");
    expect(screen.queryByRole("button", { name: "Clear name" })).not.toBeInTheDocument();
    // The focused "Clear name" button is gone, so focus lands on the name input.
    await waitFor(() => expect(screen.getByLabelText("Display name")).toHaveFocus());
  });

  it("keeps the name input focusable (read-only, not disabled) while saving", async () => {
    let resolveSave: (value: Awaited<ReturnType<typeof updateDisplayName>>) => void = () => {};
    mockUpdateName.mockReturnValue(new Promise((resolve) => (resolveSave = resolve)));
    renderForm();

    const input = screen.getByLabelText("Display name");
    fireEvent.change(input, { target: { value: "Grace" } });
    input.focus();
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => expect(input).toHaveAttribute("readonly"));
    expect(input).not.toBeDisabled();
    expect(input).toHaveFocus();

    resolveSave({ ok: true, displayName: "Grace" });
    await waitFor(() => expect(input).not.toHaveAttribute("readonly"));
    expect(input).toHaveFocus();
  });

  it("keeps focus on Clear name while clearing and when clearing fails", async () => {
    let resolveSave: (value: Awaited<ReturnType<typeof updateDisplayName>>) => void = () => {};
    mockUpdateName.mockReturnValue(new Promise((resolve) => (resolveSave = resolve)));
    renderForm();

    const clearButton = screen.getByRole("button", { name: "Clear name" });
    clearButton.focus();
    fireEvent.click(clearButton);

    await waitFor(() => expect(clearButton).toHaveAttribute("aria-disabled", "true"));
    expect(clearButton).not.toBeDisabled();
    expect(clearButton).toHaveFocus();

    resolveSave({ ok: false, error: "Something went wrong. Try again." });
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong.");
    expect(clearButton).not.toHaveAttribute("aria-disabled");
    expect(clearButton).toHaveFocus();
  });

  it("shows the action's error as an alert", async () => {
    mockUpdateName.mockResolvedValue({ ok: false, error: "Keep it to 40 characters or fewer." });
    renderForm();

    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "Grace" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Keep it to 40 characters or fewer.",
    );
    expect(refresh).not.toHaveBeenCalled();
  });

  it("removes the photo after confirming and falls back to the initial avatar", async () => {
    mockRemove.mockResolvedValue({ ok: true });
    const { container } = renderForm();
    expect(container.querySelector(`img[src="${photoUrl}"]`)).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));
    expect(mockRemove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));

    await waitFor(() => expect(mockRemove).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(container.querySelector("img")).toBeNull());
    // The initial shows in both the picture card and the friend-view preview.
    expect(screen.getAllByText("A")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Remove photo" })).not.toBeInTheDocument();
    // The focused "Remove photo" button is gone, so focus lands on the upload button.
    await waitFor(() => expect(screen.getByRole("button", { name: "Upload photo" })).toHaveFocus());
    expect(refresh).toHaveBeenCalled();
  });

  it("keeps focus on Remove photo while removing and when the removal fails", async () => {
    let resolveRemove: (value: Awaited<ReturnType<typeof removeProfilePhoto>>) => void = () => {};
    mockRemove.mockReturnValue(new Promise((resolve) => (resolveRemove = resolve)));
    const { container } = renderForm();

    const removeButton = screen.getByRole("button", { name: "Remove photo" });
    removeButton.focus();
    fireEvent.click(removeButton);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));

    await waitFor(() => expect(mockRemove).toHaveBeenCalledTimes(1));
    const removingButton = await screen.findByRole("button", { name: "Removing…" });
    expect(removingButton).toHaveAttribute("aria-disabled", "true");
    expect(removingButton).not.toBeDisabled();
    // Focus comes back from the closing confirm dialog asynchronously, so wait for it.
    await waitFor(() => expect(removingButton).toHaveFocus());

    resolveRemove({ ok: false, error: "Something went wrong. Try again." });
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong.");
    expect(container.querySelector(`img[src="${photoUrl}"]`)).not.toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "Remove photo" })).toHaveFocus());
  });

  it("keeps the photo when the removal is cancelled", async () => {
    const { container } = renderForm();

    fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(mockRemove).not.toHaveBeenCalled();
    expect(container.querySelector(`img[src="${photoUrl}"]`)).not.toBeNull();
  });

  it("uploads a picked photo and shows the returned picture", async () => {
    const newUrl = "https://example.com/new.png";
    mockUpload.mockResolvedValue({ ok: true, avatarUrl: newUrl });
    const { container } = renderForm({ avatarUrl: null });

    fireEvent.click(screen.getByRole("button", { name: "Upload photo" }));
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([new Uint8Array(10)], "me.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => expect(container.querySelector(`img[src="${newUrl}"]`)).not.toBeNull());
    const formData = mockUpload.mock.calls[0][0];
    expect(formData.get("photo")).toBe(file);
    expect(screen.getByRole("button", { name: "Change photo" })).toBeInTheDocument();
  });

  it("keeps focus on the upload button while uploading and after the upload succeeds", async () => {
    const newUrl = "https://example.com/new.png";
    let resolveUpload: (value: Awaited<ReturnType<typeof uploadProfilePhoto>>) => void = () => {};
    mockUpload.mockReturnValue(new Promise((resolve) => (resolveUpload = resolve)));
    const { container } = renderForm({ avatarUrl: null });

    const uploadButton = screen.getByRole("button", { name: "Upload photo" });
    uploadButton.focus();
    fireEvent.click(uploadButton);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([new Uint8Array(10)], "me.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    expect(uploadButton).toHaveTextContent("Uploading…");
    expect(uploadButton).toHaveAttribute("aria-disabled", "true");
    expect(uploadButton).not.toBeDisabled();
    expect(uploadButton).toHaveFocus();

    resolveUpload({ ok: true, avatarUrl: newUrl });
    await waitFor(() => expect(container.querySelector(`img[src="${newUrl}"]`)).not.toBeNull());
    const changeButton = screen.getByRole("button", { name: "Change photo" });
    expect(changeButton).not.toHaveAttribute("aria-disabled");
    expect(changeButton).toHaveFocus();
  });

  it("keeps focus on the upload button when the upload fails", async () => {
    mockUpload.mockResolvedValue({ ok: false, error: "Something went wrong. Try again." });
    const { container } = renderForm({ avatarUrl: null });

    const uploadButton = screen.getByRole("button", { name: "Upload photo" });
    uploadButton.focus();
    fireEvent.click(uploadButton);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([new Uint8Array(10)], "me.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong.");
    expect(screen.getByRole("button", { name: "Upload photo" })).toHaveFocus();
    expect(uploadButton).not.toHaveAttribute("aria-disabled");
  });

  it("rejects an unsupported file type without uploading", async () => {
    const { container } = renderForm({ avatarUrl: null });

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["hi"], "notes.txt", { type: "text/plain" });
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(await screen.findByRole("alert")).toHaveTextContent("Photo must be a");
    expect(mockUpload).not.toHaveBeenCalled();
  });
});

describe("ProfileForm unsaved changes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const typeName = (value: string) =>
    fireEvent.change(screen.getByLabelText("Display name"), { target: { value } });

  it("guards an unload only while the name differs from the saved one", () => {
    renderForm();
    expect(unloadPrevented()).toBe(false);

    typeName("Grace");
    expect(unloadPrevented()).toBe(true);

    typeName("  Ada  ");
    expect(unloadPrevented()).toBe(false);
  });

  it("stops guarding once the name is saved", async () => {
    mockUpdateName.mockResolvedValue({ ok: true, displayName: "Grace" });
    renderForm();
    typeName("Grace");

    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    await screen.findByText("Saved! Friends now see you as Grace.");

    expect(unloadPrevented()).toBe(false);
  });

  it("keeps guarding when the save fails", async () => {
    mockUpdateName.mockResolvedValue({ ok: false, error: "Nope." });
    renderForm();
    typeName("Grace");

    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    await screen.findByText("Nope.");

    expect(unloadPrevented()).toBe(true);
  });

  it("asks before an in-app link leaves a changed name", () => {
    // The real `Link` only handles clicks when a router is mounted.
    const linkRouter = {
      push: () => Promise.resolve(true),
      prefetch: () => Promise.resolve(),
      asPath: "/",
      isLocaleDomain: false,
    };
    render(
      <RouterContext.Provider value={linkRouter as never}>
        <UnsavedChangesProvider>
          <ProfileForm initialDisplayName="Ada" initialAvatarUrl={null} />
          <GuardedLink href="/dashboard/friends">Friends</GuardedLink>
        </UnsavedChangesProvider>
      </RouterContext.Provider>,
    );
    typeName("Grace");

    fireEvent.click(screen.getByRole("link", { name: "Friends" }));

    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "Leave without saving? Your changes will be lost.",
    );
    expect(push).not.toHaveBeenCalled();
  });
});
