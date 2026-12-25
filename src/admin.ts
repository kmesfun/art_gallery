import "./styles.css";
import { pb } from "./pocketbase";
import { ARTWORK_COLLECTION, getEl, readPocketBaseError, toast } from "./shop";

const AUTH_COLLECTION = import.meta.env.VITE_AUTH_COLLECTION ?? "users";

interface AuthRecord {
  id: string;
  email?: string;
  isAdmin?: boolean;
}

const loginForm = getEl<HTMLFormElement>("admin-login-form");
const loginError = getEl("admin-login-error");
const password = getEl<HTMLInputElement>("admin-password");
const adminArea = getEl("admin-area");
const artForm = getEl<HTMLFormElement>("art-form");
const artError = getEl("art-form-error");
const imageUrl = getEl<HTMLInputElement>("imageUrl");
const imageFile = getEl<HTMLInputElement>("imageFile");
const dropZone = getEl("image-drop-zone");
const dropText = getEl("image-drop-text");
const preview = getEl<HTMLImageElement>("image-preview");

let selectedFile: File | null = null;

const record = () => pb.authStore.record as AuthRecord | null;
const isAdmin = () => pb.authStore.isValid && record()?.isAdmin === true;

function setError(box: HTMLElement, message: string): void {
  box.textContent = message;
  box.hidden = !message;
}

function updateUi(): void {
  const admin = isAdmin();
  loginForm.hidden = admin;
  adminArea.hidden = !admin;
  getEl("admin-identity").textContent = admin ? `Signed in as ${record()?.email || record()?.id}` : "";
}

function setFile(file: File | null): void {
  if (file && !file.type.startsWith("image/")) {
    setError(artError, "That file isn’t an image. Choose a JPG, PNG or similar.");
    return;
  }
  setError(artError, "");
  selectedFile = file;
  if (preview.src) URL.revokeObjectURL(preview.src);
  preview.hidden = !file;
  if (file) preview.src = URL.createObjectURL(file);
  else {
    preview.removeAttribute("src");
    imageFile.value = "";
  }
  dropText.textContent = file ? `${file.name}. Click to replace.` : "Drop an image here, or click to choose one";
}

async function busy(form: HTMLFormElement, label: string, work: () => Promise<void>): Promise<void> {
  const button = form.querySelector<HTMLButtonElement>("button[type=submit]")!;
  if (button.disabled) return;
  const idle = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try {
    await work();
  } finally {
    button.disabled = false;
    button.textContent = idle;
  }
}

loginForm.addEventListener("submit", (event) => {
  event.preventDefault();
  setError(loginError, "");
  void busy(loginForm, "Signing in…", async () => {
    try {
      const email = getEl<HTMLInputElement>("admin-email").value.trim();
      await pb.collection(AUTH_COLLECTION).authWithPassword(email, password.value);
      password.value = "";
      if (!isAdmin()) {
        pb.authStore.clear();
        setError(loginError, "This account doesn’t have admin access.");
      }
    } catch (error) {
      console.error(error);
      setError(
        loginError,
        `Sign-in failed: ${readPocketBaseError(error)} Use an account from the “${AUTH_COLLECTION}” collection with isAdmin turned on.`,
      );
    }
  });
});

getEl("admin-logout-btn").addEventListener("click", () => pb.authStore.clear());

imageFile.addEventListener("change", () => {
  // Cancelling the picker keeps the image already chosen.
  if (imageFile.files?.[0]) setFile(imageFile.files[0]);
});
dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropZone.classList.add("dragover");
});
dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragover"));
dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropZone.classList.remove("dragover");
  const file = event.dataTransfer?.files[0];
  if (file) setFile(file);
});

artForm.addEventListener("submit", (event) => {
  event.preventDefault();
  setError(artError, "");
  const url = imageUrl.value.trim();
  if (!url && !selectedFile) {
    setError(artError, "Add an image file or an image URL.");
    return;
  }

  void busy(artForm, "Adding…", async () => {
    const title = getEl<HTMLInputElement>("title").value.trim();
    try {
      await pb.collection(ARTWORK_COLLECTION).create({
        title,
        description: getEl<HTMLTextAreaElement>("description").value.trim(),
        basePrice: Number(getEl<HTMLInputElement>("basePrice").value),
        ...(url ? { imageUrl: url } : {}),
        ...(selectedFile ? { imageFile: selectedFile } : {}),
      });
      artForm.reset();
      setFile(null);
      toast(`“${title}” is now in the gallery.`);
    } catch (error) {
      console.error(error);
      setError(artError, `Couldn’t save the piece: ${readPocketBaseError(error)}`);
    }
  });
});

pb.authStore.onChange(updateUi, true);
