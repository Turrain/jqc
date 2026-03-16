import $ from 'jquery';
(window as any).$ = $;
(window as any).jQuery = $;

import '../calendar';
import { boot } from '../src/index';

$(() => boot());
