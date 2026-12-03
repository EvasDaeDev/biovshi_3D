// Original bitmap repertoire inspired by the PixiJS AsciiFilter demo.
// 10 CSS pixel cells; 5x7 masks expanded into an 8x8 typographic box.
// Source reference: https://pixijs.io/filters/examples/ (AsciiFilter).
export const ASCII_CELL_SIZE=10;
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
  "char": "'",
  "ink": 3,
  "hi": 8324,
  "lo": 0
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
  "char": "~",
  "ink": 5,
  "hi": 730112,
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
  "char": "o",
  "ink": 12,
  "hi": 571392,
  "lo": 14897
 },
 {
  "char": "C",
  "ink": 13,
  "hi": 541230,
  "lo": 14896
 },
 {
  "char": "X",
  "ink": 13,
  "hi": 141873,
  "lo": 17962
 },
 {
  "char": "%",
  "ink": 13,
  "hi": 267097,
  "lo": 214
 },
 {
  "char": "S",
  "ink": 15,
  "hi": 475663,
  "lo": 30753
 },
 {
  "char": "&",
  "ink": 15,
  "hi": 283212,
  "lo": 13909
 },
 {
  "char": "O",
  "ink": 16,
  "hi": 575022,
  "lo": 14897
 },
 {
  "char": "8",
  "ink": 17,
  "hi": 476718,
  "lo": 14897
 },
 {
  "char": "*",
  "ink": 17,
  "hi": 1030816,
  "lo": 686
 },
 {
  "char": "G",
  "ink": 18,
  "hi": 770606,
  "lo": 15921
 },
 {
  "char": "M",
  "ink": 18,
  "hi": 710513,
  "lo": 17969
 },
 {
  "char": "W",
  "ink": 18,
  "hi": 706097,
  "lo": 18293
 },
 {
  "char": "0",
  "ink": 19,
  "hi": 708142,
  "lo": 14905
 },
 {
  "char": "#",
  "ink": 20,
  "hi": 359754,
  "lo": 10591
 },
 {
  "char": "B",
  "ink": 20,
  "hi": 1001022,
  "lo": 31281
 },
 {
  "char": "@",
  "ink": 21,
  "hi": 712238,
  "lo": 15895
 }
].map(Object.freeze));
export const ASCII_SIZE_MIN=6,ASCII_SIZE_MAX=32,ASCII_COUNT_MIN=2,ASCII_COUNT_MAX=ASCII_GLYPHS.length;
export const ASCII_GLYPH_SHADER=`
    float asciiInk(float brightness,vec2 pixel,float size,float count){
     // Sample evenly across the full density palette, including blank and @.
     float rank=min(count-1.0,floor(clamp(brightness,0.0,1.0)*count));
     float index=floor(rank*23.0/(count-1.0)+.5);
     vec2 bits=vec2(0.0);
     if(index<1.0)bits=vec2(0.0,0.0);
     else if(index<2.0)bits=vec2(0.0,4224.0);
     else if(index<3.0)bits=vec2(8324.0,0.0);
     else if(index<4.0)bits=vec2(4224.0,132.0);
     else if(index<5.0)bits=vec2(1015808.0,0.0);
     else if(index<6.0)bits=vec2(730112.0,0.0);
     else if(index<7.0)bits=vec2(1020032.0,132.0);
     else if(index<8.0)bits=vec2(31744.0,31.0);
     else if(index<9.0)bits=vec2(571392.0,14897.0);
     else if(index<10.0)bits=vec2(541230.0,14896.0);
     else if(index<11.0)bits=vec2(141873.0,17962.0);
     else if(index<12.0)bits=vec2(267097.0,214.0);
     else if(index<13.0)bits=vec2(475663.0,30753.0);
     else if(index<14.0)bits=vec2(283212.0,13909.0);
     else if(index<15.0)bits=vec2(575022.0,14897.0);
     else if(index<16.0)bits=vec2(476718.0,14897.0);
     else if(index<17.0)bits=vec2(1030816.0,686.0);
     else if(index<18.0)bits=vec2(770606.0,15921.0);
     else if(index<19.0)bits=vec2(710513.0,17969.0);
     else if(index<20.0)bits=vec2(706097.0,18293.0);
     else if(index<21.0)bits=vec2(708142.0,14905.0);
     else if(index<22.0)bits=vec2(359754.0,10591.0);
     else if(index<23.0)bits=vec2(1001022.0,31281.0);
     else if(index<24.0)bits=vec2(712238.0,15895.0);
     vec2 cell=mod(pixel,size)*(10.0/size);
     float x=floor((cell.x-1.0)*5.0/8.0),y=floor((9.0-cell.y)*7.0/8.0);
     if(x<0.0||x>=5.0||y<0.0||y>=7.0)return 0.0;
     float row=y<4.0?y:y-4.0;
     float code=y<4.0?bits.x:bits.y;
     return mod(floor(code/exp2(5.0*row+4.0-x)),2.0);
    }
`;
