"use client"

import {
    ChevronLeft,
    ChevronRight,
    Copy,
    CreditCard,
    MoreVertical,
    Plus,
    File,
    ListFilter,
    MoreHorizontal,
    Truck,
    Users2,
    Activity,
    ArrowUpRight,
    Bookmark,
    CircleUser,
    ClipboardEdit,
    Coins,
    DraftingCompass,
    Heart,
    Home,
    MessageCircle,
    Search,
    Settings,
    Share,
    SquarePen,
    Star,
    TrendingUp,
    User,
    Wallet,
    Loader2,
    Instagram,
    Facebook,
    Linkedin
  } from "lucide-react"
  
const Google = (props: React.SVGProps<SVGSVGElement>) => (
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 488 512" fill="currentColor" {...props}>
    <path d="M488 261.8C488 403.3 381.5 512 244 512 109.8 512 0 402.2 0 261.8 0 120.5 109.8 8.4 244 8.4c72.1 0 134.3 30.8 179.9 81.9l-63.8 63.8C327.4 115.8 289.4 96 244 96c-82.6 0-149.3 67.9-149.3 151.8s66.7 151.8 149.3 151.8c99.5 0 129.2-82.1 132.8-124.9H244v-75h244.1c1.2 6.4 1.9 12.8 1.9 19.8z"/>
</svg>
);

// Custom X icon with transparent background, slightly moved down
const XIcon = (props: React.SVGProps<SVGSVGElement>) => (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" {...props}>
        <path d="M15.3687 9.42312L20.75 3.375H19.25L14.5125 8.78375L10.5187 3.375H3.25L9.04375 11.5362L3.25 18.625H4.75L10.025 12.4412L14.2812 18.625H20.75L14.8562 10.37L15.3687 9.42312ZM11.1969 11.75L10.5516 10.8525L5.19375 4.125H7.4375L11.7656 9.77625L12.4109 10.6737L17.8062 17.375H15.5625L11.1969 11.75Z" fill="currentColor" transform="translate(0, 0.5)"/>
    </svg>
);

  export const Icons = {
    spinner: Loader2,
    home: Home,
    trending: TrendingUp,
    search: Search,
    wallet: Wallet,
    user: User,
    settings: Settings,
    activity: Activity,
    add: Plus,
    bookmark: Bookmark,
    share: Share,
    heart: Heart,
    message: MessageCircle,
    compass: DraftingCompass,
    post: SquarePen,
    star: Star,
    circleUser: CircleUser,
    edit: ClipboardEdit,
    coins: Coins,
    chevronLeft: ChevronLeft,
    chevronRight: ChevronRight,
    copy: Copy,
    creditCard: CreditCard,
    moreVertical: MoreVertical,
    file: File,
    listFilter: ListFilter,
    moreHorizontal: MoreHorizontal,
    truck: Truck,
    users: Users2,
    arrowUpRight: ArrowUpRight,
    google: Google,
    instagram: Instagram,
    facebook: Facebook,
    linkedin: Linkedin,
    x: XIcon, // Use the custom XIcon here
  }
  