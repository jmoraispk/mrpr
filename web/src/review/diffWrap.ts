/** 'off' when you chose no wrapping; long lines wrap otherwise. */
export const WRAP_KEY = 'mrpr-diff-wrap'

export const storedWrap = () => localStorage.getItem(WRAP_KEY) !== 'off'
