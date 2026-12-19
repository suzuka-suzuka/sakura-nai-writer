import { useId } from 'react'
import { ERATO, EUTERPE, GLM, KAYRA, SIGURD, XIALONG } from '../core/models'

// Small, local landscape illustrations for the writing models.
const skies:Record<string,string[]>={
  [GLM]:['#272773','#7974d9','#f6a4b1'],
  [XIALONG]:['#b5576b','#ffaa79','#ffdcac'],
  [KAYRA]:['#0c4058','#34a89f','#c2e6b0'],
  [ERATO]:['#583475','#c270ac','#ffbb9c'],
  [EUTERPE]:['#a47147','#e5ad6e','#ffe6a8'],
  [SIGURD]:['#2d5480','#659bc9','#ffdabc'],
}
export function ModelArt({model}:{model:string}){
  const id=useId()
  const sky=skies[model]??['#424463','#9085ba','#e7b4be']
  return <svg className="model-art" viewBox="0 0 96 56" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
        <stop stopColor={sky[0]}/><stop offset=".58" stopColor={sky[1]}/><stop offset=".86" stopColor={sky[2]}/>
      </linearGradient>
    </defs>
    <path fill={`url(#${id})`} d="M0 0h96v56H0z"/>
    {model===GLM?<>
      <path fill="#fff7d9" d="M57 7a11 11 0 1 0 13 16A12 12 0 0 1 57 7Z"/>
      <path fill="#fff9eb" d="m29 8 1 4 4 1-4 1-1 4-1-4-4-1 4-1zm48 1 1 2 2 1-2 1-1 2-1-2-2-1 2-1z"/>
      <path fill="#fff" opacity=".85" d="M14 6h1.6v1.6H14zm31 17h2v2h-2zm40-1h1.5v1.5H85zM41 7h1.5v1.5H41z"/>
      <path fill="#534b93" d="m0 24 17 6 11-2 25 12 22-9 9 2 12-6v29H0z"/>
      <path fill="#2c2c63" d="m0 30 18 6 16 1 29 12 33-17v24H0z"/>
      <path fill="#151937" d="m0 39 16 3 7 4 15 1 19 5 22-10 17-3v17H0z"/>
      <path stroke="#ffdead" strokeWidth="1.6" d="M16 40h3m4 3h2m53 1h3m4-3h5"/>
    </>:model===XIALONG?<>
      <circle cx="33" cy="23" r="13" fill="#fff1bf"/>
      <path fill="#fff2bb" opacity=".75" d="M0 23q8-3 12-2l24 3H0zm39 6 19-3 10 2z"/>
      <path fill="#cf7764" d="m0 34 12-6 17 8 15-4 11 3 19-12 22 10v23H0z"/>
      <path fill="#844256" d="m0 32 21 7 31 8 30-13 14 1v21H0z"/>
      <path fill="#392337" d="M0 38q23 5 37 16l23-12 14-1 22-12v27H0z"/>
      <path fill="#432435" d="M67 5l1.5 7q5 5 11 5l-8 2v4l9 3-7 2v4l9 4-9 1v7H61v-7l-9-1 9-4v-4l-7-2 9-3v-4l-8-2q6 0 11-5Z"/>
      <path stroke="#ffce8d" strokeWidth="2" d="M65 21h4m-5 10h6m-6 9h6"/>
    </>:model===KAYRA?<>
      <circle cx="54" cy="19" r="10" fill="#e3ffcd"/>
      <path fill="#558f84" d="m0 22 21 7 9-5 25 13 17-8 24-12v39H0z"/>
      <path fill="#155463" d="m0 29 22 6 11-2 11 7 25 1 27-15v30H0z"/>
      <path fill="#81ccaa" d="m23 41 57-1-28 5 25 7-30 4-22-7 20-4z"/>
      <path fill="#0b333f" d="m0 40 52 16H0zm96-5L60 56h36zM14 5 5 23h5L2 35h7L0 47h30l-9-12h6l-9-12h5zm17 15-6 13h4l-7 11h19l-7-11h4zM84 12 76 28h5l-8 14h23l-9-14h5z"/>
      <path stroke="#edffcd" d="M44 42h13m-9 4h11m-21 4h15"/>
    </>:model===ERATO?<>
      <circle cx="62" cy="22" r="12" fill="#ffdbb0"/>
      <path fill="#995988" d="m0 38 27-13 18 10 13-2 15 6 23-9v26H0z"/>
      <path fill="#754375" d="M0 37h96v19H0z"/>
      <path fill="#ffc7bb" opacity=".84" d="M55 38h16l-9 2zm4 4h6l11 2H53zm-6 6 13-2 7 2z"/>
      <path fill="#34213f" d="m0 39 16-6 36 10 4 6 40 6v1H0zM7 12l22-7 21 9H7zm3 4h37v3H10zm3 3h6v22h-6zm12 0h6v22h-6zm12 0h6v24h-6zM83 50q-5-23 2-33 6 9 2 35z"/>
    </>:model===EUTERPE?<>
      <circle cx="60" cy="24" r="14" fill="#fff1bf"/>
      <path fill="#c18053" d="M0 30q27 12 49 4t47-6v28H0z"/>
      <path fill="#895143" d="M0 34q18-13 50 3t46 4v15H0z"/>
      <path fill="#472f36" d="M0 41q38 15 65 4t31-11v22H0zM17 39l3-18h10l3 21zm-1-18 9-9 9 9z"/>
      <path stroke="#472f36" strokeWidth="3" d="m10 12 30 15M17 5l16 29"/>
      <path stroke="#ffe5aa" strokeWidth="3" d="M24 28h2"/>
    </>:model===SIGURD?<>
      <path fill="#e7effc" d="m0 37 23-22 12 10L51 5l21 28 14-15 10 7v31H0z"/>
      <path fill="#48739b" d="m0 37 23-22-2 15 10-4 20-21-7 17 8-4 9 17 2-12 9 10 14-15-3 13 13-6v31H0z"/>
      <path fill="#244267" d="m0 28 31 15 29-5 12-10 24 6v22H0z"/>
      <path fill="#102540" d="m0 34 12 4 14 10 25 1 45-13v20H0z"/>
    </>:<>
      <path fill="#fff2e7" d="m44 6 4 13 13 4-13 4-4 13-4-13-13-4 13-4zm23 16 2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>
      <path fill="#3c345c" d="M0 36q21-2 46 11T96 34v22H0z"/>
    </>}
  </svg>
}
