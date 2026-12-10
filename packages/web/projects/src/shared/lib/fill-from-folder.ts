import { freeRepositoryKey } from '@landed/contracts';
import { folderName } from './folder-name';
import type { RepositoryForm } from './repository-form';
import type { PickedRepository } from '../ui/LocationsField';

/**
 * Fills what a folder says about a repository: the key from the folder's name while it
 * follows the folder (one no other repository has), the name while it follows it too, and for
 * a new repository its main branch; the remote while none is set.
 */
export function fillFromFolder(
    form: RepositoryForm,
    picked: PickedRepository,
    options: {
        readonly keyFollows: boolean;
        readonly nameFollows: boolean;
        readonly isNew: boolean;
        readonly takenKeys: ReadonlySet<string>;
    },
): void {
    const set = { shouldDirty: true, shouldValidate: form.formState.isSubmitted };
    if (options.keyFollows && picked.path.trim() !== '') {
        form.setValue('key', freeRepositoryKey(picked.path, options.takenKeys), set);
    }
    if (options.nameFollows) form.setValue('name', folderName(picked.path), set);
    if (options.isNew && picked.mainBranch !== null) {
        form.setValue('mainBranch', picked.mainBranch, set);
    }
    if (picked.remoteUrl !== null && (form.getValues('remoteUrl') ?? '') === '') {
        form.setValue('remoteUrl', picked.remoteUrl, set);
    }
}
