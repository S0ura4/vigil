import "server-only";
import { getDb } from "@vigil/db";

export const db = () => getDb();
