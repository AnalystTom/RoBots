### Fixed

- When the disk did not have room for a voice model, RoBots downloaded it until the disk was full and then showed an error. On RoBots 0.79 and earlier, that error was only "Could not download the voice model. Try again." Now RoBots checks the free disk space first, keeps the disk from filling up, and says that it needs more free disk space.
- When RoBots could not write the voice model to its data folder, it said "Could not download the voice model. Try again." Now it says that RoBots needs read and write access to the folder.
