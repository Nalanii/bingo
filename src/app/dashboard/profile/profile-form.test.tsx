// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { removeProfilePhoto, updateDisplayName, uploadProfilePhoto } from "./actions";
import { ProfileForm } from "./profile-form";

vi.mock("./actions", () => ({
  updateDisplayName: vi.fn(),
  uploadProfilePhoto: vi.fn(),
  removeProfilePhoto: vi.fn(),
}));

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const mockUpdateName = vi.mocked(updateDisplayName);
const mockUpload = vi.mocked(uploadProfilePhoto);
const mockRemove = vi.mocked(removeProfilePhoto);

const photoUrl = "https://example.com/photo.png";

function renderForm({
  displayName = "Ada",
  avatarUrl = photoUrl,
}: { displayName?: string | null; avatarUrl?: string | null } = {}) {
  return render(<ProfileForm initialDisplayName={displayName} initialAvatarUrl={avatarUrl} />);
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

  it("saves the name trimmed and refreshes the route", async () => {
    mockUpdateName.mockResolvedValue({ ok: true, displayName: "Grace Hopper" });
    renderForm();

    const saveButton = screen.getByRole("button", { name: "Save name" });
    expect(saveButton).toBeDisabled();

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

  it("leaves focus alone when clearing the name fails", async () => {
    mockUpdateName.mockResolvedValue({ ok: false, error: "Something went wrong. Try again." });
    renderForm();

    const clearButton = screen.getByRole("button", { name: "Clear name" });
    clearButton.focus();
    fireEvent.click(clearButton);

    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong.");
    expect(screen.getByLabelText("Display name")).not.toHaveFocus();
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
    expect(screen.getByText("A")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove photo" })).not.toBeInTheDocument();
    // The focused "Remove photo" button is gone, so focus lands on the upload button.
    await waitFor(() => expect(screen.getByRole("button", { name: "Upload photo" })).toHaveFocus());
    expect(refresh).toHaveBeenCalled();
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

  it("rejects an unsupported file type without uploading", async () => {
    const { container } = renderForm({ avatarUrl: null });

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["hi"], "notes.txt", { type: "text/plain" });
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(await screen.findByRole("alert")).toHaveTextContent("Photo must be a");
    expect(mockUpload).not.toHaveBeenCalled();
  });
});
