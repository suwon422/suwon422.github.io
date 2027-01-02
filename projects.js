// 사이트 이름, 소개, 작품 목록은 이 파일에서만 고치면 된다.

const SITE = {
  name: 'SUWONLEE',
  intro: '3D 작업과 게임 데모를 모아 두는 곳',
  links: [
    // { label: 'YouTube', url: 'https://...' },
  ],
}

// 주제. 첫 화면에서 아래로 내리면 이 순서대로 나온다. color는 바탕색 (흰 글자가 읽히는 진한 색)
const TOPICS = [
  { name: '숲', color: '#17402c' },
  { name: '서스펜션', color: '#1d3a57' },
  { name: '오프로드', color: '#8f4524' },
  { name: '트랙', color: '#43464d' },
]

// 작품을 넣으면 그 주제 아래에 하나씩 나온다. 위에 적은 작품이 먼저 나온다.
//
// 꼭 필요한 값
//   id       주소에 쓰는 영문 이름 (겹치면 안 됨)
//   title, kind, date, summary
//   topic    TOPICS에 적은 주제 이름
//   thumb    16:9 이미지 (화면 가득 커지므로 가로 1920 이상)
//   color    작품 페이지 바탕색. 흰 글자가 읽히는 진한 색으로
//
// 보여 줄 것 (있는 것만 쓰면 되고, 여러 개를 같이 써도 된다)
//   play     웹에서 실행되는 데모 폴더         'projects/mygame/' (첫 화면에서 바로 열린다)
//   model    3D 모델 .glb 파일                'projects/robot/robot.glb'
//   video    유튜브 영상 ID                   'dQw4w9WgXcQ'
//   images   이미지 목록                      ['projects/robot/1.jpg']
//   links    버튼 목록                        [{ label: '다운로드', url: 'https://...' }]
const PROJECTS = [
  {
    id: 'forest-path',
    topic: '숲',
    title: '숲길',
    kind: '걸어 다니는 3D 숲',
    date: '2026.12',
    summary: '비 온 뒤 햇살이 드는 온대 숲길. 앞뒤로 끝없이 이어집니다.',
    thumb: 'thumbs/forest-path.jpg',
    color: '#17402c',
    play: 'projects/forest-path/',
  },
  {
    id: 'forest-stream',
    topic: '숲',
    title: '물가 숲',
    kind: '걸어 다니는 3D 숲',
    date: '2026.12',
    summary: '맑은 개울을 따라 걷는 숲. 물이 돌에 부딪혀 갈라지고 거품이 입니다.',
    thumb: 'thumbs/forest-stream.jpg',
    color: '#1d3f4a',
    play: 'projects/forest-stream/',
  },
  {
    id: 'suspension-lab',
    topic: '서스펜션',
    title: '서스펜션 실험장',
    kind: '운전하는 3D 실험장',
    date: '2026.12',
    summary: '서스펜션 15종을 앞뒤로 바꿔 끼우고 험지를 달리며 수치를 비교합니다.',
    thumb: 'thumbs/suspension-lab.jpg',
    color: '#1d3a57',
    play: 'projects/suspension-lab/',
  },
  {
    id: 'suspension-game',
    topic: '서스펜션',
    title: '서스펜션 게임',
    kind: '운전하는 3D 게임판',
    date: '2026.12',
    summary: '실험장을 게임용으로 가볍게 줄인 버전. 서스펜션을 골라 바로 달립니다.',
    thumb: 'thumbs/suspension-game.jpg',
    color: '#1d3a57',
    play: 'projects/suspension-game/',
  },
  {
    id: 'rock-buggy',
    topic: '서스펜션',
    title: '락 버기',
    kind: '운전하는 3D 차량',
    date: '2026.12',
    summary: '직접 모델링한 4링크 락 버기로 바위밭과 산길을 달립니다. 네 바퀴 조향과 디퍼렌셜 잠금을 지원합니다.',
    thumb: 'thumbs/rock-buggy.jpg',
    color: '#1d3a57',
    play: 'projects/rock-buggy/',
  },
  {
    id: 'prerunner',
    topic: '서스펜션',
    title: '프리러너',
    kind: '운전하는 3D 차량',
    date: '2026.12',
    summary: '녹슨 쿠페를 개조한 사막 경주차. 앞 더블 위시본, 뒤 3링크 서스펜션으로 험지를 달립니다.',
    thumb: 'thumbs/prerunner.jpg',
    color: '#1d3a57',
    play: 'projects/prerunner/',
  },
  {
    id: 'crawler-truck',
    topic: '서스펜션',
    title: '크롤러 트럭',
    kind: '운전하는 3D 차량',
    date: '2026.12',
    summary: '앞뒤 판스프링에 통축을 얹은 80년대풍 검정 픽업으로 바위밭과 산길을 달립니다. 판스프링과 섀클이 실제로 휘고 움직입니다.',
    thumb: 'thumbs/crawler-truck.jpg',
    color: '#1d3a57',
    play: 'projects/crawler-truck/',
  },
  {
    id: 'desert-run',
    topic: '오프로드',
    title: '사막 달리기',
    kind: '운전하는 3D 사막',
    date: '2026.12',
    summary: '모래와 흙, 자갈이 섞인 사막 길을 달립니다. 바퀴마다 흙먼지와 흙덩이가 튀고 지나간 자국이 땅에 남습니다.',
    thumb: 'thumbs/desert-run.jpg',
    color: '#8f4524',
    play: 'projects/desert-run/',
  },
  {
    id: 'mountain-climb',
    topic: '오프로드',
    title: '바위 숲길 달리기',
    kind: '운전하는 3D 산길',
    date: '2026.12',
    summary: '락버기를 몰고 바위와 나무뿌리, 돌계단이 이어진 숲속 산길을 오릅니다. 바퀴마다 서스펜션이 따로 움직이며 바위를 타고 넘습니다.',
    thumb: 'thumbs/mountain-climb.jpg',
    color: '#4b5d2a',
    play: 'projects/mountain-climb/',
  },
  {
    id: 'track-lab',
    topic: '트랙',
    title: '트랙 실험장',
    kind: '운전하는 3D 실험장',
    date: '2027.01',
    summary: '전차 궤도 서스펜션 13종을 골라 몰아 봅니다. 토션바부터 판스프링, 크리스티, 유기압까지 실제 연결 구조대로 움직이고 스프링과 댐퍼, 스프로킷과 아이들러 위치를 바꿀 수 있습니다.',
    thumb: 'thumbs/track-lab.jpg',
    color: '#43464d',
    play: 'projects/track-lab/',
  },
]
