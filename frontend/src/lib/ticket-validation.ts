import { categories, deviceTypes, type NewTicket } from '@/types/domain'

export const attachmentTypes = ['image/png', 'image/jpeg', 'image/webp']
export const maxAttachmentBytes = 5 * 1024 * 1024
export const maxAttachments = 3

export function validateAttachments(files: File[]): string | null {
  if (files.length > maxAttachments) return 'A maximum of three images is allowed.'
  if (files.some(file => !attachmentTypes.includes(file.type) || file.size > maxAttachmentBytes || file.size === 0)) {
    return 'Choose non-empty PNG, JPEG or WebP images up to 5 MB each.'
  }
  return null
}

export function validateNewTicket(input: NewTicket): string | null {
  const title = input.title.trim()
  const description = input.description.trim()
  if (!title || !description) return 'Complete the title and description.'
  if (title.length > 120 || description.length > 3000) return 'The title must be at most 120 characters and the description at most 3000.'
  if (!categories.includes(input.category)) return 'Choose a valid issue category.'
  if (!deviceTypes.includes(input.deviceType)) return 'Choose an affected device or service.'
  if (input.location.trim().length > 100) return 'Location must not exceed 100 characters.'
  return validateAttachments(input.files)
}
