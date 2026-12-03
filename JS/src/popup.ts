import {startPopup} from './presentation/popup-controller.ts';
import {ChromePopupPort} from './infrastructure/chrome/popup-port.ts';
startPopup(new ChromePopupPort());
