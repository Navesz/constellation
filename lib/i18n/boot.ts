import { DEFAULT_LOCALE, LANGUAGE_PARAMETER, LANGUAGE_STORAGE_KEY } from "./locale.ts";

/**
 * Runs in the head, before anything is painted.
 *
 * The page arrives in the default language, because a static file cannot know its
 * reader. This script sets <html lang> right away and, when the reader needs the
 * other language, holds the words back (see globals.css) until the page can say
 * them, instead of showing one language and swapping it. They appear by
 * themselves after three seconds if the page never takes over.
 *
 * It repeats chooseLocale in plain JavaScript; tests/language.test.mjs keeps both equal.
 */
export const LANGUAGE_BOOT_SCRIPT = `(function(){try{
var asked=[new URLSearchParams(location.search).get("${LANGUAGE_PARAMETER}")];
try{asked.push(sessionStorage.getItem("${LANGUAGE_STORAGE_KEY}"),localStorage.getItem("${LANGUAGE_STORAGE_KEY}"))}catch(e){}
asked=asked.concat(navigator.languages||navigator.language||[]);
var root=document.documentElement;
for(var i=0;i<asked.length;i++){
var match=/^\\s*(en|pt)(?=[-_]|\\s*$)/i.exec(asked[i]||"");
if(match){root.lang=match[1].toLowerCase()==="pt"?"pt-BR":"en";break}
}
if(root.lang!=="${DEFAULT_LOCALE}"){
root.dataset.translating="";
setTimeout(function(){delete root.dataset.translating},3000)
}
}catch(e){}})()`;
