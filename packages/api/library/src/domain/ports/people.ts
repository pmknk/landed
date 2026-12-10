/** What the library context reads about people, who belong to the identity context. */
export interface People {
    /** A user's name, to show who saved a version; null when they are not known. */
    nameOf(userId: string): Promise<string | null>;
}
