import mediator, { Mediator, IEventDisposer } from './mediator';
import rideLanguageService from '@services/rideLanguageService';
import { SharingService } from './SharingService';
import { HotKeysService } from './HotKeysService';
import testRunnerService, { TestRunnerService } from '@services/TestRunnerService';

export {
    mediator,
    Mediator,
    type IEventDisposer,
    HotKeysService,
    SharingService,
    rideLanguageService,
    testRunnerService,
    TestRunnerService
};
