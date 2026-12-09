// Text widths for checking a layout in Node, where there is no browser to
// measure with: each character's width in the map's label fonts, measured in
// the browser from the page's own fonts (December 8, 2026). Kerning is left
// out, so an estimate runs up to about a pixel wide, never narrow by more.
//   map-label       DM Sans 600, 12.5px: per character (below)
//   value-label     DM Mono 11px: 6.6px a character
//   quadrant-label  DM Mono 500 10.5px, spaced: 7.141px a character
const SANS = {"0":8.727,"1":4.355,"2":7.211,"3":7.497,"4":7.97,"5":7.723,"6":7.902,"7":6.696,"8":7.813,"9":7.902," ":3.06,"!":3.648,"\"":4.31,"#":10.511,"$":7.463,"%":10.849,"&":9.595,"'":2.329,"(":4.948,")":4.948,"*":6.295,"+":7.134,",":2.839,"-":7.068,".":2.952,"/":3.866,":":2.991,";":3.293,"<":7.134,"=":7.134,">":7.134,"?":6.685,"@":12.925,"A":8.694,"B":7.848,"C":9.144,"D":8.771,"E":7.223,"F":6.874,"G":9.646,"H":8.808,"I":3.272,"J":6.62,"K":7.911,"L":6.873,"M":10.906,"N":8.984,"O":9.758,"P":7.551,"Q":9.758,"R":7.746,"S":7.463,"T":7.334,"U":8.447,"V":8.694,"W":12.545,"X":8.133,"Y":7.737,"Z":7.089,"[":4.484,"\\":3.754,"]":4.484,"^":8.256,"_":8.824,"`":2.854,"a":7.168,"b":8.073,"c":7.461,"d":8.081,"e":7.401,"f":4.524,"g":7.312,"h":7.57,"i":3.301,"j":3.317,"k":6.952,"l":3.176,"m":11.577,"n":7.558,"o":7.563,"p":8.073,"q":8.081,"r":4.972,"s":6.534,"t":5.263,"u":7.545,"v":6.929,"w":10.045,"x":6.863,"y":7.374,"z":6.01,"{":5.72,"|":3.272,"}":5.72,"~":7.134,"·":2.952,"–":8.601,"—":11.311,"’":3.023,"‘":3.023,"“":5.348,"”":5.348,"é":7.401,"è":7.401,"ü":7.545,"ö":7.563,"ä":7.168,"ñ":7.558,"ç":7.461,"…":8.141,"×":7.134,"€":9.798,"£":7.745,"≈":8.185};
const MONO = { 'value-label': 6.6, 'quadrant-label': 7.141 };

export function measureText(text, className) {
  const chars = [...String(text ?? '')];
  if (className !== 'map-label') return chars.length * (MONO[className] ?? 6.6);
  return chars.reduce((sum, ch) => sum + (SANS[ch] ?? 7.4), 0);
}
