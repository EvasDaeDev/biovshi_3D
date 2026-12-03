// Fixed 8x8 framebuffer-pixel cells; 5x7 ASCII ink plus padding.
// Each row has five bits, with the top four and last three rows packed
// separately to remain exactly representable in highp GLSL floats.
export const ASCII_CELL_SIZE=8;
export const ASCII_GLYPHS=Object.freeze([
 {
  "char": " ",
  "ink": 0,
  "hi": 0,
  "lo": 0
 },
 {
  "char": ".",
  "ink": 2,
  "hi": 0,
  "lo": 4224
 },
 {
  "char": ":",
  "ink": 4,
  "hi": 4224,
  "lo": 132
 },
 {
  "char": "-",
  "ink": 5,
  "hi": 1015808,
  "lo": 0
 },
 {
  "char": "+",
  "ink": 9,
  "hi": 1020032,
  "lo": 132
 },
 {
  "char": "=",
  "ink": 10,
  "hi": 31744,
  "lo": 31
 },
 {
  "char": "%",
  "ink": 13,
  "hi": 267097,
  "lo": 214
 },
 {
  "char": "*",
  "ink": 17,
  "hi": 1030816,
  "lo": 686
 },
 {
  "char": "#",
  "ink": 20,
  "hi": 359754,
  "lo": 10591
 },
 {
  "char": "@",
  "ink": 21,
  "hi": 712238,
  "lo": 15895
 }
].map(Object.freeze));
export const ASCII_GLYPH_SHADER=`
    float asciiInk(float brightness,vec2 pixel){
     float index=min(9.0,floor(clamp(brightness,0.0,1.0)*10.0));
     vec2 bits=vec2(0.0);
     if(index<1.0)bits=vec2(0.0);
     else if(index<2.0)bits=vec2(0.0,4224.0);
     else if(index<3.0)bits=vec2(4224.0,132.0);
     else if(index<4.0)bits=vec2(1015808.0,0.0);
     else if(index<5.0)bits=vec2(1020032.0,132.0);
     else if(index<6.0)bits=vec2(31744.0,31.0);
     else if(index<7.0)bits=vec2(267097.0,214.0);
     else if(index<8.0)bits=vec2(1030816.0,686.0);
     else if(index<9.0)bits=vec2(359754.0,10591.0);
     else if(index<10.0)bits=vec2(712238.0,15895.0);
     vec2 cell=mod(floor(pixel),${ASCII_CELL_SIZE}.0);
     float x=cell.x-1.0,y=7.0-cell.y;
     if(x<0.0||x>=5.0||y>=7.0)return 0.0;
     float row=y<4.0?y:y-4.0;
     float code=y<4.0?bits.x:bits.y;
     return mod(floor(code/exp2(5.0*row+4.0-x)),2.0);
    }
`;
