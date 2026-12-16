// Largest value a Postgres INTEGER (INT4, 32-bit signed) column can hold.
// Used to reject too-large numbers with a 400 before they reach the database.
export const MAX_INT32 = 2_147_483_647;
