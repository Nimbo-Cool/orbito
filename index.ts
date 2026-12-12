import { registerRootComponent } from 'expo';

// 背景定位任務必須在最外層先定義，App 被系統喚醒時才找得到
import './src/locationTask';
import App from './App';

registerRootComponent(App);
