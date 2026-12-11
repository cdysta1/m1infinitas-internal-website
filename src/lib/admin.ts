import type { Models } from 'appwrite';

// Checks the server-assigned Appwrite Auth `admin` label.
// Destructive operations are always re-verified server-side inside the
// `project-interactions` Appwrite Function.
export function isAdminUser(
  user: Models.User<Models.Preferences> | null | undefined,
): boolean {
  return Boolean(user && Array.isArray(user.labels) && user.labels.includes('admin'));
}
