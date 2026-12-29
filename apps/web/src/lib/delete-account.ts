export const DELETE_CONFIRM_TOKEN = "EXCLUIR"

export function isDeleteConfirmed(input: string): boolean {
  return input.trim().toUpperCase() === DELETE_CONFIRM_TOKEN
}
