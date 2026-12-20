// 사이트 이름, 소개, 작품 목록은 이 파일에서만 고치면 된다.

const SITE = {
  name: 'SUWONLEE',
  intro: '3D 작업과 게임 데모를 모아 두는 곳',
  links: [
    // { label: 'YouTube', url: 'https://...' },
  ],
}

// 작품을 넣으면 첫 화면 아래에 목록이 생긴다. 위에 적은 작품이 먼저 나온다.
//
// 꼭 필요한 값
//   id       주소에 쓰는 영문 이름 (겹치면 안 됨)
//   title, kind, date, summary
//   thumb    16:9 이미지
//   color    작품 페이지 바탕색. 흰 글자가 읽히는 진한 색으로
//
// 보여 줄 것 (있는 것만 쓰면 되고, 여러 개를 같이 써도 된다)
//   play     웹에서 실행되는 데모 폴더         'projects/mygame/'
//   model    3D 모델 .glb 파일                'projects/robot/robot.glb'
//   video    유튜브 영상 ID                   'dQw4w9WgXcQ'
//   images   이미지 목록                      ['projects/robot/1.jpg']
//   links    버튼 목록                        [{ label: '다운로드', url: 'https://...' }]
const PROJECTS = [
  // {
  //   id: 'robot',
  //   title: '로봇',
  //   kind: '3D 모델',
  //   date: '2026.12',
  //   summary: '작품 설명',
  //   thumb: 'thumbs/robot.jpg',
  //   color: '#1d3b6f',
  //   model: 'projects/robot/robot.glb',
  // },
]
